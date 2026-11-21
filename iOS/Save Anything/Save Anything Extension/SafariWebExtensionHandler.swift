import SafariServices

/// iPhone/iPad: there is no Save panel, so the extension saves through Safari's own download (Files ▸ Downloads).
/// Replying without an "id" tells content.js to use that path.
class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        let resp = NSExtensionItem()
        resp.userInfo = [SFExtensionMessageKey: ["unsupported": true]]
        context.completeRequest(returningItems: [resp], completionHandler: nil)
    }
}
