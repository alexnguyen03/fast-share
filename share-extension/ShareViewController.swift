import ImageIO
import UIKit
import UniformTypeIdentifiers

final class ShareViewController: UIViewController {
    private let groupId = "group.com.alexnguyen03.fastshare"
    private let maxDirectBytes = 20 * 1024 * 1024
    private let maxThumbnailPixelSize = 4096
    private var didStart = false

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !didStart else { return }
        didStart = true
        Task { await collect() }
    }

    private func collect() async {
        guard let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: groupId) else {
            finish()
            return
        }
        let inbox = container.appendingPathComponent("incoming", isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: inbox, withIntermediateDirectories: true)
        } catch {
            finish()
            return
        }

        cleanStaleInboxFiles(in: inbox)

        var names: [String] = []
        let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
        for item in items {
            for provider in item.attachments ?? [] {
                if let name = await store(provider, in: inbox, index: names.count) {
                    names.append(name)
                }
            }
        }

        if !names.isEmpty,
           let data = try? JSONSerialization.data(withJSONObject: ["images": names]) {
            try? data.write(to: inbox.appendingPathComponent("manifest.json"), options: .atomic)
        }
        await openHost()
        finish()
    }

    private func cleanStaleInboxFiles(in inbox: URL) {
        guard !FileManager.default.fileExists(atPath: inbox.appendingPathComponent("manifest.json").path),
              let existing = try? FileManager.default.contentsOfDirectory(at: inbox, includingPropertiesForKeys: nil) else {
            return
        }
        for file in existing where file.lastPathComponent.hasPrefix("shared-") {
            try? FileManager.default.removeItem(at: file)
        }
    }

    private func store(_ provider: NSItemProvider, in inbox: URL, index: Int) async -> String? {
        let type = UTType.image.identifier
        guard provider.hasItemConformingToTypeIdentifier(type) else { return nil }
        return await withCheckedContinuation { continuation in
            provider.loadFileRepresentation(forTypeIdentifier: type) { url, _ in
                guard let url else {
                    continuation.resume(returning: nil)
                    return
                }
                let stored = self.storeOriginalImage(from: url, in: inbox, index: index)
                continuation.resume(returning: stored)
            }
        }
    }

    private func storeOriginalImage(from url: URL, in inbox: URL, index: Int) -> String? {
        let ext = url.pathExtension.lowercased()
        let supported = ["png", "jpg", "jpeg", "gif", "webp"]
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        let stamp = Int(Date().timeIntervalSince1970 * 1000)

        let byteSize = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        if supported.contains(ext), byteSize > 0, byteSize <= maxDirectBytes {
            let name = "shared-\(stamp)-\(index).\(ext)"
            let destination = inbox.appendingPathComponent(name)
            try? FileManager.default.removeItem(at: destination)
            if (try? FileManager.default.copyItem(at: url, to: destination)) != nil {
                return name
            }
        }

        // Stream-downsample HEIC/camera photos with ImageIO so the Share Extension stays well
        // under iOS's ~120 MB memory limit and under the host's 20 MiB upload limit.
        guard let source = CGImageSourceCreateWithURL(url as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary) else {
            return nil
        }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxThumbnailPixelSize,
        ]
        guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
              let jpeg = UIImage(cgImage: cgImage).jpegData(compressionQuality: 0.9) else {
            return nil
        }
        let name = "shared-\(stamp)-\(index).jpg"
        let destination = inbox.appendingPathComponent(name)
        try? FileManager.default.removeItem(at: destination)
        do {
            try jpeg.write(to: destination, options: .atomic)
            return name
        } catch {
            return nil
        }
    }

    @MainActor
    private func openHost() async {
        guard let url = URL(string: "fastshare://share") else { return }
        // NSExtensionContext.open(_:) fails silently in Share Extensions; walk the responder chain
        // to UIApplication.open(_:options:completionHandler:) first, then fall back to extensionContext.
        var responder: UIResponder? = self
        while let current = responder {
            if let app = current as? UIApplication {
                await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
                    app.open(url, options: [:]) { _ in
                        continuation.resume()
                    }
                }
                try? await Task.sleep(nanoseconds: 150_000_000)
                return
            }
            responder = current.next
        }
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            if let context = extensionContext {
                context.open(url) { _ in
                    continuation.resume()
                }
            } else {
                continuation.resume()
            }
        }
    }

    private func finish() {
        extensionContext?.completeRequest(returningItems: [], completionHandler: nil)
    }
}
