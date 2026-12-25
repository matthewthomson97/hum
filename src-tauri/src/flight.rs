//! The cover's way from now playing to the whole screen and back, on a Mac. The window can't be made
//! larger bit by bit without the page stuttering, and nothing in it can be seen beyond its edge. So the
//! cover flies over it, in a window of its own as large as the screen, which macOS moves by itself. The
//! real window changes its size underneath, once nobody can see it.

use std::cell::RefCell;
use std::ffi::c_void;

use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::{MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{NSBackingStoreType, NSColor, NSImage, NSScreen, NSWindow, NSWindowCollectionBehavior, NSWindowStyleMask};
use objc2_foundation::{NSData, NSNumber, NSObjectNSKeyValueCoding, NSPoint, NSRect, NSSize, NSString};
use objc2_quartz_core::{CABasicAnimation, CACurrentMediaTime, CALayer, CAMediaTiming, CAMediaTimingFunction, CATransaction, kCAFillModeBackwards, kCAFilterTrilinear, kCAGravityResizeAspect, kCAGravityResizeAspectFill};

/// Where the small cover lies in the page, from its top left, and how round its corners are.
#[derive(serde::Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct Place {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub round: f64,
}

struct Flight {
    window: Retained<NSWindow>,
    dark: Retained<CALayer>,
    /// Both of these lie in it: with round corners as the page draws it, and square on black.
    cover: Retained<CALayer>,
    round: Retained<CALayer>,
    square: Retained<CALayer>,
    screen: NSRect,
    side: f64,
    middle: NSPoint,
}
thread_local!(static FLIGHT: RefCell<Option<Flight>> = const { RefCell::new(None) });

const SOFT: [f32; 4] = [0.45, 0.05, 0.15, 1.0];
const EVEN: [f32; 4] = [0.42, 0.0, 0.58, 1.0];
/// Above the menu bar and what's in it.
const OVER_ALL: isize = 26;

fn layer(at: NSRect) -> Retained<CALayer> {
    let l = CALayer::new();
    l.setFrame(at);
    l
}

/// The largest square in the middle of a screen, below its camera: its middle from the bottom left, and its side.
fn fit(w: f64, h: f64, top: f64) -> (NSPoint, f64) {
    (NSPoint::new(w / 2.0, (h - top) / 2.0), w.min(h - top))
}

/// Has what's moved go on from where it is, over the part `when` of the time.
fn go(l: &CALayer, what: &str, to: f64, ms: f64, when: (f64, f64), curve: [f32; 4]) {
    let key = NSString::from_str(what);
    unsafe {
        let from = l.presentationLayer().and_then(|p| p.valueForKeyPath(&key)).or_else(|| l.valueForKeyPath(&key));
        let to = NSNumber::new_f64(to);
        l.setValue_forKeyPath(Some(&to), &key);
        l.removeAnimationForKey(&key);
        if ms <= 0.0 {
            return;
        }
        let a = CABasicAnimation::animationWithKeyPath(Some(&key));
        a.setFromValue(from.as_deref());
        a.setToValue(Some(&to));
        a.setDuration(ms / 1000.0 * (when.1 - when.0));
        a.setBeginTime(CACurrentMediaTime() + ms / 1000.0 * when.0);
        a.setFillMode(kCAFillModeBackwards);
        a.setTimingFunction(Some(&CAMediaTimingFunction::functionWithControlPoints(curve[0], curve[1], curve[2], curve[3])));
        l.addAnimation_forKey(&a, Some(&key));
    }
}

fn at_once(f: impl FnOnce()) {
    CATransaction::begin();
    CATransaction::setDisableActions(true);
    f();
    CATransaction::commit();
}

impl Flight {
    /// Laid out at the large size, so that it lands sharp.
    fn new(main: MainThreadMarker, screen: &NSScreen, picture: &[u8]) -> Option<Flight> {
        let frame = screen.frame();
        let (middle, side) = fit(frame.size.width, frame.size.height, screen.safeAreaInsets().top);
        let img = NSImage::initWithData(<NSImage as objc2::AnyThread>::alloc(), &NSData::with_bytes(picture))?;
        let img = unsafe { img.CGImageForProposedRect_context_hints(std::ptr::null_mut(), None, None) }?;
        let img: &AnyObject = (*img).as_ref();

        let window = unsafe { NSWindow::initWithContentRect_styleMask_backing_defer(NSWindow::alloc(main), frame, NSWindowStyleMask::Borderless, NSBackingStoreType::Buffered, false) };
        unsafe { window.setReleasedWhenClosed(false) };
        // Not solid, or macOS would stop drawing hum's window under it.
        window.setOpaque(false);
        window.setBackgroundColor(Some(&NSColor::clearColor()));
        window.setHasShadow(false);
        window.setIgnoresMouseEvents(true);
        window.setLevel(OVER_ALL);
        window.setCollectionBehavior(NSWindowCollectionBehavior::CanJoinAllSpaces | NSWindowCollectionBehavior::FullScreenAuxiliary | NSWindowCollectionBehavior::Stationary);
        window.setFrame_display(frame, false);
        let view = window.contentView()?;
        view.setWantsLayer(true);
        let root = view.layer()?;

        let whole = NSRect::new(NSPoint::new(0.0, 0.0), frame.size);
        let own = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(side, side));
        let (dark, cover, round, square) = (layer(whole), layer(own), layer(own), layer(own));
        let black = NSColor::blackColor();
        dark.setBackgroundColor(Some(&black.CGColor()));
        square.setBackgroundColor(Some(&black.CGColor()));
        for (l, how) in unsafe { [(&round, kCAGravityResizeAspectFill), (&square, kCAGravityResizeAspect)] } {
            unsafe { l.setContents(Some(img)) };
            l.setContentsGravity(how);
            l.setMinificationFilter(unsafe { kCAFilterTrilinear });
            l.setMasksToBounds(true);
            cover.addSublayer(l);
        }
        cover.setPosition(middle);
        root.addSublayer(&dark);
        root.addSublayer(&cover);
        Some(Flight { window, dark, cover, round, square, screen: frame, side, middle })
    }

    /// The middle of a place in the page, seen from the bottom left of the screen, and how much smaller it is.
    fn seen(&self, page: &NSWindow, p: Place) -> (NSPoint, f64) {
        let high = page.contentView().map_or(0.0, |v| v.frame().size.height);
        let r = page.convertRectToScreen(NSRect::new(NSPoint::new(p.x, high - p.y - p.h), NSSize::new(p.w, p.h)));
        (NSPoint::new(r.origin.x + p.w / 2.0 - self.screen.origin.x, r.origin.y + p.h / 2.0 - self.screen.origin.y), p.w / self.side)
    }

    /// The corners and the fine line around it, as wide as they are in the page.
    fn edge(&self, p: Place, scale: f64) {
        self.round.setCornerRadius(p.round / scale);
        self.round.setBorderWidth(1.0 / scale);
        self.round.setBorderColor(Some(&NSColor::colorWithSRGBRed_green_blue_alpha(1.0, 1.0, 1.0, 0.22).CGColor()));
    }

    fn fly(&self, to: (NSPoint, f64), large: bool, ms: f64) {
        go(&self.cover, "position.x", to.0.x, ms, (0.0, 1.0), SOFT);
        go(&self.cover, "position.y", to.0.y, ms, (0.0, 1.0), SOFT);
        go(&self.cover, "transform.scale", to.1, ms, (0.0, 1.0), SOFT);
        let shown = if large { 1.0 } else { 0.0 };
        go(&self.square, "opacity", shown, ms, if large { (0.3, 0.75) } else { (0.15, 0.6) }, EVEN);
        go(&self.dark, "opacity", shown, ms, if large { (0.0, 0.7) } else { (0.0, 0.8) }, EVEN);
    }
}

/// # Safety
/// `window` is hum's NSWindow.
unsafe fn page<'a>(window: *mut c_void) -> Option<&'a NSWindow> {
    unsafe { window.cast::<NSWindow>().as_ref() }
}

/// Puts the cover over the window: at `from`, off to the whole screen, or without that already there.
pub fn begin(window: *mut c_void, picture: &[u8], from: Option<Place>, ms: f64) -> bool {
    let (Some(main), Some(page)) = (MainThreadMarker::new(), unsafe { page(window) }) else { return false };
    let Some(f) = page.screen().and_then(|s| Flight::new(main, &s, picture)) else { return false };
    end();
    at_once(|| {
        f.fly((f.middle, 1.0), true, 0.0);
        if let Some(p) = from {
            let at = f.seen(page, p);
            f.edge(p, at.1);
            f.fly(at, false, 0.0);
        }
    });
    f.window.orderFrontRegardless();
    if from.is_some() {
        // What isn't on the screen yet has nowhere to go on from.
        CATransaction::flush();
        at_once(|| f.fly((f.middle, 1.0), true, ms));
    }
    FLIGHT.replace(Some(f));
    true
}

/// Back to its place in the page, from wherever it is. Without one it fades.
pub fn home(window: *mut c_void, to: Option<Place>, ms: f64) {
    let Some(page) = (unsafe { page(window) }) else { return };
    FLIGHT.with_borrow(|f| {
        let Some(f) = f else { return };
        at_once(|| match to {
            Some(p) => {
                let at = f.seen(page, p);
                f.edge(p, at.1);
                f.fly(at, false, ms);
            }
            None => [&f.cover, &f.dark].into_iter().for_each(|l| go(l, "opacity", 0.0, ms, (0.0, 1.0), EVEN)),
        });
    });
}

pub fn end() {
    if let Some(f) = FLIGHT.take() {
        f.window.orderOut(None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lies_in_the_middle_below_the_camera() {
        assert_eq!(fit(1728.0, 1117.0, 37.0), (NSPoint::new(864.0, 540.0), 1080.0));
        assert_eq!(fit(3440.0, 1440.0, 0.0), (NSPoint::new(1720.0, 720.0), 1440.0));
    }
}
