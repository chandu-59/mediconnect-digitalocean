import AppKit

// Reuse the existing artwork, flattening its alpha channel for the App Store.
let source = NSImage(contentsOfFile: "../frontend/public/icons/icon-512.png")!
let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 1024, pixelsHigh: 1024,
                              bitsPerSample: 8, samplesPerPixel: 3, hasAlpha: false,
                              isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0,
                              bitsPerPixel: 0)!
let bounds = NSRect(x: 0, y: 0, width: 1024, height: 1024)
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)!
NSColor.white.setFill()
bounds.fill()
NSGraphicsContext.current?.imageInterpolation = .high
source.draw(in: bounds)
NSGraphicsContext.restoreGraphicsState()
let target = "MediConnect/Assets.xcassets/AppIcon.appiconset/AppIcon.png"
try bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: target))
