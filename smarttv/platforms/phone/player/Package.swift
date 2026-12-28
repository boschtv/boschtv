// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "BoschtvPlayer",
    platforms: [.iOS(.v16)],
    products: [.library(name: "BoschtvPlayer", targets: ["BoschPlayer"])],
    dependencies: [.package(name: "capacitor-ios", path: "../ios/App/CapApp-SPM/symlinks/capacitor-ios")],
    targets: [
        // VideoLAN's own build and the app's font, put here by fetch-vlckit.mjs (npm install).
        .binaryTarget(name: "MobileVLCKit", path: "vendor/MobileVLCKit.xcframework"),
        .target(name: "BoschPlayer", dependencies: ["MobileVLCKit", .product(name: "Capacitor", package: "capacitor-ios")], resources: [.copy("Resources/geist.ttf")])
    ]
)
