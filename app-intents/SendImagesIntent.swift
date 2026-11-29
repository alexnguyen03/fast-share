import AppIntents
import ImageIO
import UIKit

@available(iOS 16.0, *)
private enum FastShareIntentError: Error, CustomLocalizedStringResourceConvertible {
    case noImagesSelected
    case appGroupUnavailable
    case couldNotStoreImages

    var localizedStringResource: LocalizedStringResource {
        switch self {
        case .noImagesSelected:
            return "Select at least one screenshot or image first."
        case .appGroupUnavailable:
            return "Fast Share cannot open its shared inbox. Reinstall the signed Fast Share app."
        case .couldNotStoreImages:
            return "Fast Share could not prepare the selected images."
        }
    }
}

@available(iOS 16.0, *)
struct SendImagesIntent: AppIntent {
    static let title: LocalizedStringResource = "Send Images to Fast Share"
    static let description = IntentDescription(
        "Send one or more screenshots or images to Fast Share. The images open in the editor; the computer is chosen there before delivery.",
        categoryName: "Sharing",
        searchKeywords: ["fast share", "share", "send", "screenshot", "computer"]
    )
    static let openAppWhenRun = true

    @Parameter(
        title: "Images",
        description: "Screenshots or images to send.",
        supportedTypeIdentifiers: ["public.image"]
    )
    var images: [IntentFile]

    func perform() async throws -> some IntentResult {
        try await MainActor.run {
            try self.writeIncomingImages()
        }
        return .result()
    }

    private func writeIncomingImages() throws {
        let incoming: URL
        if let container = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: "group.com.alexnguyen03.fastshare"
        ) {
            incoming = container.appendingPathComponent("incoming", isDirectory: true)
        } else {
            // AppIntents run in the app process, so work inside the app data
            // directory when the app group entitlement is unavailable.
            guard let support = FileManager.default.urls(
                for: .applicationSupportDirectory,
                in: .userDomainMask
            ).first,
            let bundleID = Bundle.main.bundleIdentifier else {
                throw FastShareIntentError.appGroupUnavailable
            }
            incoming = support
                .appendingPathComponent(bundleID, isDirectory: true)
                .appendingPathComponent("incoming", isDirectory: true)
        }

        try FileManager.default.createDirectory(at: incoming, withIntermediateDirectories: true)

        let stamp = Int(Date().timeIntervalSince1970 * 1000)
        var names: [String] = []
        for (index, image) in images.enumerated() {
            guard let name = storeOriginalImage(image, stamp: stamp, index: index, in: incoming) else {
                continue
            }
            names.append(name)
        }

        guard !names.isEmpty else {
            if images.isEmpty {
                throw FastShareIntentError.noImagesSelected
            }
            throw FastShareIntentError.couldNotStoreImages
        }

        try JSONSerialization.data(withJSONObject: ["images": names]).write(
            to: incoming.appendingPathComponent("manifest.json"),
            options: .atomic
        )
    }

    private func storeOriginalImage(_ image: IntentFile, stamp: Int, index: Int, in incoming: URL) -> String? {
        let supported = ["png", "jpg", "jpeg", "gif", "webp"]
        let maxDirectBytes = 20 * 1024 * 1024
        let sourceExtension = URL(fileURLWithPath: image.filename).pathExtension.lowercased()
        let rawData = image.data

        if supported.contains(sourceExtension), !rawData.isEmpty, rawData.count <= maxDirectBytes {
            let name = "shared-\(stamp)-\(index).\(sourceExtension)"
            let destination = incoming.appendingPathComponent(name)
            try? FileManager.default.removeItem(at: destination)
            do {
                try rawData.write(
                    to: destination,
                    options: [.atomic, .completeFileProtectionUnlessOpen]
                )
                return name
            } catch {
                return nil
            }
        }

        guard let source = CGImageSourceCreateWithData(rawData as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else {
            return nil
        }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 4096,
        ]
        guard let cgImage = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
              let jpeg = UIImage(cgImage: cgImage).jpegData(compressionQuality: 0.9) else {
            return nil
        }
        let name = "shared-\(stamp)-\(index).jpg"
        let destination = incoming.appendingPathComponent(name)
        try? FileManager.default.removeItem(at: destination)
        do {
            try jpeg.write(
                to: destination,
                options: [.atomic, .completeFileProtectionUnlessOpen]
            )
            return name
        } catch {
            return nil
        }
    }
}

@available(iOS 16.0, *)
struct FastShareShortcutsProvider: AppShortcutsProvider {
    @AppShortcutsBuilder
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: SendImagesIntent(),
            phrases: [
                "Send images to \(.applicationName)",
                "Share screenshots with \(.applicationName)",
            ],
            shortTitle: "Send images",
            systemImageName: "paperplane.fill"
        )
    }
}
