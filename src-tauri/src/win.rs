//! Covering the screen from a maximised window, on Windows. Tauri's own full screen takes two steps:
//! first the window loses its frame and with that shows everything a little up and to the left, and
//! only then it gets its size. Seen from the page, which lies still, that's a jerk. Here the window
//! stays maximised and gets as large as the screen in one step, over a page that's that large already.

use std::cell::RefCell;

use tauri::WebviewWindow;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Gdi::{BLACK_BRUSH, ClientToScreen, FillRect, GetMonitorInfoW, GetStockObject, HBRUSH, HDC, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow};
use windows::Win32::System::Com::{CLSCTX_ALL, CoCreateInstance};
use windows::Win32::UI::Shell::{DefSubclassProc, ITaskbarList2, SetWindowSubclass, TaskbarList};
use windows::Win32::UI::WindowsAndMessaging::{
    GWL_STYLE, GetClientRect, GetWindowLongW, GetWindowRect, IsIconic, IsZoomed, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE, SWP_NOZORDER, SetWindowLongW, SetWindowPos,
    WINDOWPOS, WM_ERASEBKGND, WM_NCCALCSIZE, WM_WINDOWPOSCHANGING, WS_OVERLAPPEDWINDOW,
};

thread_local! {
    /// Where the window was, and its style, while it covers the screen. Only the main thread looks.
    static WAS: RefCell<Option<(RECT, i32)>> = const { RefCell::new(None) };
}

/// While it covers the screen, all of the window is the page: Tauri would keep it off the taskbar. And
/// Windows would put a maximised window back in its usual place, so it's told where it goes here.
unsafe extern "system" fn whole(h: HWND, msg: u32, w: WPARAM, l: LPARAM, _id: usize, _data: usize) -> LRESULT {
    let covers = || WAS.with(|x| x.borrow().is_some());
    // Behind the page it's black then, like the page.
    if msg == WM_ERASEBKGND && covers() {
        let mut inside = RECT::default();
        unsafe {
            let _ = GetClientRect(h, &mut inside);
            FillRect(HDC(w.0 as _), &inside, HBRUSH(GetStockObject(BLACK_BRUSH).0));
        }
        return LRESULT(1);
    }
    if matches!(msg, WM_NCCALCSIZE | WM_WINDOWPOSCHANGING)
        && covers()
        && !unsafe { IsIconic(h) }.as_bool()
        && let Some(s) = screen(h)
    {
        // Windows keeps what these point at for as long as the message lasts.
        if msg == WM_WINDOWPOSCHANGING {
            // Also when only the frame is to be looked at again: the window can be asked that while it's
            // still in its old place, and would show the page from there for a moment.
            let to = unsafe { &mut *(l.0 as *mut WINDOWPOS) };
            (to.x, to.y, to.cx, to.cy) = (s.left, s.top, s.right - s.left, s.bottom - s.top);
            to.flags &= !(SWP_NOMOVE | SWP_NOSIZE);
        } else {
            // First in both of the shapes this comes in. What sticks out of the screen isn't the page's.
            let page = unsafe { &mut *(l.0 as *mut RECT) };
            *page = RECT { left: page.left.max(s.left), top: page.top.max(s.top), right: page.right.min(s.right), bottom: page.bottom.min(s.bottom) };
        }
        return LRESULT(0);
    }
    unsafe { DefSubclassProc(h, msg, w, l) }
}

fn screen(h: HWND) -> Option<RECT> {
    let mut i = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
    unsafe { GetMonitorInfoW(MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST), &mut i) }.as_bool().then_some(i.rcMonitor)
}
/// Has the taskbar stay behind the window, or come back in front.
fn over_taskbar(h: HWND, on: bool) {
    let bar: windows::core::Result<ITaskbarList2> = unsafe { CoCreateInstance(&TaskbarList, None, CLSCTX_ALL) };
    if let Ok(bar) = bar {
        unsafe {
            let _ = bar.HrInit();
            let _ = bar.MarkFullscreenWindow(h, on);
        }
    }
}
fn place(h: HWND, r: RECT, more: windows::Win32::UI::WindowsAndMessaging::SET_WINDOW_POS_FLAGS) -> bool {
    unsafe { SetWindowPos(h, None, r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_FRAMECHANGED | more) }.is_ok()
}

/// Makes the page as large as the screen while the window isn't yet. Says no if the window isn't
/// maximised, or its corner isn't that of the screen: Tauri's way is for those.
pub fn ahead(window: &WebviewWindow, h: HWND) -> bool {
    let Some(s) = screen(h) else { return false };
    let (mut corner, mut inside) = (POINT::default(), RECT::default());
    let same = unsafe { IsZoomed(h).as_bool() && ClientToScreen(h, &mut corner).as_bool() && GetClientRect(h, &mut inside).is_ok() } && (corner.x, corner.y) == (s.left, s.top) && inside.right == s.right - s.left;
    if !same || WAS.with(|x| x.borrow().is_some()) {
        return false;
    }
    let (w, t) = (s.right - s.left, s.bottom - s.top);
    // Straight at the web view. Told through Tauri, it would keep to that share of the window ever after.
    let us = h.0 as isize;
    window
        .with_webview(move |v| unsafe {
            let c = v.controller();
            let mut holds = HWND::default();
            if c.ParentWindow(&mut holds).is_ok() && holds.0 as isize != us {
                let _ = SetWindowPos(holds, None, 0, 0, w, t, SWP_NOZORDER | SWP_NOACTIVATE);
            }
            let _ = c.SetBounds(RECT { left: 0, top: 0, right: w, bottom: t });
        })
        .is_ok()
}

pub fn cover(h: HWND, on: bool) -> bool {
    if on {
        let mut was = RECT::default();
        let Some(s) = screen(h) else { return false };
        let style = unsafe { GetWindowLongW(h, GWL_STYLE) };
        if unsafe { !IsZoomed(h).as_bool() || GetWindowRect(h, &mut was).is_err() || !SetWindowSubclass(h, Some(whole), 0x68756d, 0).as_bool() } {
            return false;
        }
        // Before anything else: other messages can come in while it asks, and would see half of it done.
        over_taskbar(h, true);
        WAS.with(|x| *x.borrow_mut() = Some((was, style)));
        // Windows won't let a maximised window with a frame go past where it belongs. This alone doesn't
        // show yet: it counts from the next step on, which is the one that makes it larger.
        unsafe { SetWindowLongW(h, GWL_STYLE, style & !(WS_OVERLAPPEDWINDOW.0 as i32)) };
        if place(h, s, Default::default()) {
            return true;
        }
    }
    let Some((was, style)) = WAS.with(|x| x.borrow_mut().take()) else { return false };
    over_taskbar(h, false);
    let frame = WS_OVERLAPPEDWINDOW.0 as i32;
    unsafe { SetWindowLongW(h, GWL_STYLE, (GetWindowLongW(h, GWL_STYLE) & !frame) | (style & frame)) };
    // Put another way by hand in the meantime, it's left where it is.
    if unsafe { IsZoomed(h).as_bool() && !IsIconic(h).as_bool() } {
        place(h, was, SWP_NOACTIVATE);
    }
    !on
}
