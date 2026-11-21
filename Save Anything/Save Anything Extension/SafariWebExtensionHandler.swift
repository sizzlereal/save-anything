import SafariServices
import AppKit
import os.log

/// Receives save requests from the extension and shows the standard macOS Save panel.
/// Protocol: begin(name) -> panel -> {id} | {cancelled}; chunk(id, base64); end(id); abort(id).
class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    private static var targets: [String: URL] = [:]
    private static let log = OSLog(subsystem: "com.sean.saveanything", category: "save")

    func beginRequest(with context: NSExtensionContext) {
        let item = context.inputItems.first as? NSExtensionItem
        let msg = item?.userInfo?[SFExtensionMessageKey] as? [String: Any] ?? [:]
        let reply: ([String: Any]) -> Void = { r in
            let resp = NSExtensionItem()
            resp.userInfo = [SFExtensionMessageKey: r]
            context.completeRequest(returningItems: [resp], completionHandler: nil)
        }

        switch msg["cmd"] as? String {
        case "begin":
            let name = (msg["name"] as? String) ?? "download"
            DispatchQueue.main.async { Self.begin(name: name, reply: reply) }
        case "quick":
            let name = (msg["name"] as? String) ?? "download"
            reply(Self.quick(name: name))
        case "chunk":
            guard let id = msg["id"] as? String, let url = Self.targets[id],
                  let b64 = msg["data"] as? String, let data = Data(base64Encoded: b64) else {
                return reply(["error": "bad chunk"])
            }
            do {
                let h = try FileHandle(forWritingTo: url)
                defer { try? h.close() }
                try h.seekToEnd()
                try h.write(contentsOf: data)
                reply(["ok": true])
            } catch {
                reply(["error": "write failed: \(error.localizedDescription)"])
            }
        case "end":
            guard let id = msg["id"] as? String, let url = Self.targets.removeValue(forKey: id) else {
                return reply(["error": "unknown save"])
            }
            reply(["ok": true, "path": url.path])
        case "abort":
            if let id = msg["id"] as? String, let url = Self.targets.removeValue(forKey: id) {
                try? FileManager.default.removeItem(at: url)
            }
            reply(["ok": true])
        default:
            reply(["error": "unknown command"])
        }
    }

    private static func begin(name: String, reply: @escaping ([String: Any]) -> Void) {
        // The extension host is a background process that macOS doesn't treat as an active app, so a panel
        // shown with begin() appears but never gets key focus. Become an accessory app, activate, and run
        // the panel modally so it owns the event loop and takes mouse and keyboard input.
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        app.activate(ignoringOtherApps: true)

        let panel = NSSavePanel()
        panel.nameFieldStringValue = name
        panel.canCreateDirectories = true
        panel.isExtensionHidden = false
        panel.title = "Save As"
        panel.level = .modalPanel
        panel.makeKeyAndOrderFront(nil)

        let result = panel.runModal()
        guard result == .OK, let url = panel.url else { return reply(["cancelled": true]) }
        let fm = FileManager.default
        try? fm.removeItem(at: url)
        guard fm.createFile(atPath: url.path, contents: nil) else {
            os_log(.error, log: log, "could not create %@", url.path)
            return reply(["error": "could not create file"])
        }
        let id = UUID().uuidString
        targets[id] = url
        reply(["id": id])
    }

    /// Saves straight into the real ~/Downloads (needs the downloads entitlement), picking a free filename.
    private static func quick(name: String) -> [String: Any] {
        guard let pw = getpwuid(getuid()), let home = pw.pointee.pw_dir else { return ["error": "no home"] }
        let dir = URL(fileURLWithPath: String(cString: home)).appendingPathComponent("Downloads")
        let fm = FileManager.default
        let base = (name as NSString).deletingPathExtension, ext = (name as NSString).pathExtension
        var url = dir.appendingPathComponent(name), n = 1
        while fm.fileExists(atPath: url.path) {
            n += 1
            url = dir.appendingPathComponent(ext.isEmpty ? "\(base) \(n)" : "\(base) \(n).\(ext)")
        }
        guard fm.createFile(atPath: url.path, contents: nil) else { return ["error": "could not create file in Downloads"] }
        let id = UUID().uuidString
        targets[id] = url
        return ["id": id]
    }
}
