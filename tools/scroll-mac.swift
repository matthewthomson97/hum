// Scrolls a page of hum on a Mac the way a trackpad does, with its glide at the end, and takes pictures
// of it meanwhile. WebKit moves a page on its own thread there, which no other system shows.
//   swift tools/scroll-mac.swift <address> <script to run first> <folder> [<style to try>]
import AppKit
import WebKit

let args = CommandLine.arguments
let out = args[3], style = args.count > 4 ? args[4] : ""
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
func push(_ way: Int32, _ done: @escaping () -> Void) {
    var steps: [(Int32, Int64, Int64)] = [(0, 1, 0)]
    for _ in 0..<20 { steps.append((way * 9, 2, 0)) }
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
after(9) {
    let first = try! String(contentsOfFile: args[2], encoding: .utf8)
    view.callAsyncJavaScript(first, arguments: ["style": style], in: nil, in: .page) { r in
        print("ready:", r)
        film()
        rounds(3)
    }
}
after(80) { print("too slow"); exit(1) }
app.run()
