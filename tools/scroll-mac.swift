// Scrolls a page of hum on a Mac the way a trackpad does, with its glide at the end, and takes pictures
// of it meanwhile. WebKit moves a page on its own thread there, which no other system shows.
//   swift tools/scroll-mac.swift <address> <script to run first> <folder> <style to try> <what>
// What: "home" goes up and down it. "list" stops in many places of Tracks, and takes a picture of each as it
// is (a) and drawn afresh (b): they should be the same. "queue" films it opening for the
// first time, and "flings" the list going by.
import AppKit
import WebKit

let args = CommandLine.arguments
let out = args[3], style = args[4], what = args[5]
let app = NSApplication.shared
app.setActivationPolicy(.regular)

final class Log: NSObject, WKScriptMessageHandler {
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { print(m.body) }
}
let config = WKWebViewConfiguration()
config.userContentController.add(Log(), name: "log")
let window = NSWindow(contentRect: NSRect(x: 0, y: 60, width: 1800, height: 860), styleMask: [.titled], backing: .buffered, defer: false)
let view = WKWebView(frame: window.contentView!.bounds, configuration: config)
view.autoresizingMask = [.width, .height]
window.contentView!.addSubview(view)
window.makeKeyAndOrderFront(nil)
app.activate(ignoringOtherApps: true)
view.load(URLRequest(url: URL(string: args[1])!))

func after(_ s: Double, _ f: @escaping () -> Void) { DispatchQueue.main.asyncAfter(deadline: .now() + s, execute: f) }
/// Moves the page by `y` points. The phases are those of fingers on a trackpad, and of the glide after them.
func wheel(_ y: Int32, phase: Int64, glide: Int64) {
    guard let e = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: y, wheel2: 0, wheel3: 0) else { return }
    e.setIntegerValueField(.scrollWheelEventIsContinuous, value: 1)
    e.setIntegerValueField(.scrollWheelEventScrollPhase, value: phase)
    e.setIntegerValueField(.scrollWheelEventMomentumPhase, value: glide)
    let main = CGDisplayBounds(CGMainDisplayID())
    e.location = CGPoint(x: window.frame.minX + 1000, y: main.height - window.frame.minY - 500)
    if let n = NSEvent(cgEvent: e) { view.scrollWheel(with: n) }
}
/// One push: fingers for a third of a second, then the glide.
func push(_ way: Int32, long: Double = 1, _ done: @escaping () -> Void) {
    var steps: [(Int32, Int64, Int64)] = [(0, 1, 0)]
    for _ in 0..<Int(20 * long) { steps.append((way * 9, 2, 0)) }
    steps.append((0, 4, 0))
    steps.append((way * 9, 0, 1))
    var v = 9.0
    while v > 0.6 { v *= 0.955; steps.append((way * Int32(v.rounded(.up)), 0, 2)) }
    steps.append((0, 0, 3))
    for (i, s) in steps.enumerated() { after(Double(i) / 60) { wheel(s.0, phase: s.1, glide: s.2) } }
    after(Double(steps.count) / 60 + 0.4, done)
}
var shots = 0, busy = true
func film() {
    guard busy else { return }
    shots += 1
    let p = Process()
    p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    p.arguments = ["-x", "-o", "-t", "jpg", "-l\(window.windowNumber)", "\(out)/\(String(format: "%03d", shots)).jpg"]
    p.terminationHandler = { _ in DispatchQueue.main.async { film() } }
    try? p.run()
}
func rounds(_ n: Int) {
    if n == 0 {
        busy = false
        view.evaluateJavaScript("window.told()") { _, _ in after(0.5) { exit(0) } }
        return
    }
    push(-1) { push(1) { rounds(n - 1) } }
}
func picture(_ name: String, _ done: @escaping () -> Void) {
    let p = Process()
    p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    p.arguments = ["-x", "-o", "-t", "jpg", "-l\(window.windowNumber)", "\(out)/\(name).jpg"]
    p.terminationHandler = { _ in DispatchQueue.main.async { done() } }
    try? p.run()
}
/// With the pointer over the list, as it is for whoever scrolls it.
func stops(_ n: Int) {
    if n == 0 { exit(0) }
    let main = CGDisplayBounds(CGMainDisplayID()), name = String(format: "%02d", n)
    CGWarpMouseCursorPosition(CGPoint(x: window.frame.minX + 700, y: main.height - window.frame.minY - 420))
    push(n % 4 == 0 ? 1 : -1, long: 0.4 + Double(n % 3) * 0.7) {
        picture(name + "a") {
            view.evaluateJavaScript("window.afresh()") { _, _ in after(0.6) { picture(name + "b") { stops(n - 1) } } }
        }
    }
}
/// The screen where the window is, for so many seconds.
func record(_ seconds: Int) {
    let p = Process(), main = CGDisplayBounds(CGMainDisplayID()), f = window.frame
    p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    p.arguments = ["-x", "-v", "-V", "\(seconds)", "-R\(Int(f.minX)),\(Int(main.height - f.maxY)),\(Int(f.width)),\(Int(f.height))", "\(out)/film.mov"]
    p.terminationHandler = { _ in exit(0) }
    try? p.run()
}
func fling(_ n: Int) {
    CGWarpMouseCursorPosition(CGPoint(x: window.frame.minX + 700, y: CGDisplayBounds(CGMainDisplayID()).height - window.frame.minY - 420))
    if n > 0 { push(n % 4 == 0 ? 1 : -1, long: 1.5) { fling(n - 1) } }
}
/// Opened, closed and opened again, and then now playing opened and closed. Recording takes a few seconds to start.
func queue() {
    record(17)
    for t in [12.5, 14.5] { after(t) { view.evaluateJavaScript("window.whole()") { _, _ in } } }
    for t in [7.0, 9.0, 10.5] { after(t) { view.evaluateJavaScript("window.queue()") { _, _ in } } }
}
after(9) {
    let first = try! String(contentsOfFile: args[2], encoding: .utf8)
    view.callAsyncJavaScript(first, arguments: ["style": style, "what": what], in: nil, in: .page) { r in
        print("ready:", r)
        if what == "list" { stops(14) } else if what == "queue" { queue() } else if what == "flings" { record(16); after(5) { fling(12) } } else { film(); rounds(3) }
    }
}
after(80) { print("too slow"); exit(1) }
app.run()
