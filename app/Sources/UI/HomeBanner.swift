import SwiftUI

/// The banner at the top of the home page: the Figmod mark and wordmark on the glow of the
/// project's banner artwork.
///
/// It is two images, both rendered from the artwork's own source (CLAUDE.md says how): the
/// glow, and the mark with its wordmark on a clear background. The glow is as wide as a section
/// of the page in a window of the default size, where it is drawn as rendered. At any other
/// width only its middle is resized. Its ends, with the rim that bends round the corners, keep
/// their shape, and the mark stays centred at its size.
///
/// The glow comes in moving and settles: each time the banner comes into view it is stirred,
/// and over a few seconds it comes to rest as the artwork has it, and stays so. `BannerFlow`
/// does the stirring. The image has square corners and is clipped here, so that the banner's
/// own outline keeps still meanwhile.
struct HomeBanner: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var isOnScreen = false
    /// Counts the times the banner has come into view: each sets the glow settling afresh.
    @State private var arrivals = 0

    /// The height the glow was rendered at. The banner never scales vertically.
    private static let height: CGFloat = 168
    /// How much of each end of the glow keeps its shape: half the height, the share the
    /// artwork's own layout rule leaves unstretched.
    private static let end: CGFloat = 84
    /// The corners the glow was shaped for.
    private static let radius: CGFloat = 10
    /// How long the glow takes to settle, in seconds.
    private static let settling: TimeInterval = 8

    var body: some View {
        let isStill = reduceMotion
        Image("BannerGlow")
            .resizable(capInsets: EdgeInsets(top: 0, leading: Self.end, bottom: 0, trailing: Self.end))
            // Stirred through, then settling, from the start each time: keyframes and not an
            // animation of a value, because an animation begun before the last has ended is
            // added to it, and switching to the app and back a few times stirred the glow
            // further than the first time ever did.
            .keyframeAnimator(initialValue: 1.0, trigger: arrivals) { glow, stir in
                glow.modifier(BannerFlow(stir: isStill ? 0 : stir))
            } keyframes: { _ in
                KeyframeTrack {
                    MoveKeyframe(1.0)
                    LinearKeyframe(0.0, duration: Self.settling, timingCurve: .easeOut)
                }
            }
            .frame(height: Self.height)
            .background(WindowVisibility(isVisible: $isOnScreen))
            .clipShape(RoundedRectangle(cornerRadius: Self.radius))
            .overlay { Image("BannerMark") }
            .accessibilityElement()
            .accessibilityAddTraits(.isImage)
            .accessibilityLabel("Figmod: Figma app UI/UX client mod")
            .onChange(of: isOnScreen) {
                if isOnScreen { arrivals += 1 }
            }
    }
}

/// Draws a view as a liquid that has been stirred: each point from a little way off, by the
/// waves of `bannerFlow` (BannerFlow.metal). `stir` is how much, and animates: as it falls to
/// nothing the waves move on about a turn and die away, and at nothing the view is drawn
/// as it is, at no cost.
private struct BannerFlow: ViewModifier, @preconcurrency Animatable {
    var stir: Double

    var animatableData: Double {
        get { stir }
        set { stir = newValue }
    }

    /// How far one wave moves the view when it is stirred the most, in points.
    private nonisolated static let reach = 15.0
    /// The most the waves move it together: one whole and one by half, on each axis.
    private nonisolated static let maxOffset = CGSize(width: reach * 1.5, height: reach * 1.5)
    /// Where each of the four waves starts in its turn, and how far it goes on as the view
    /// settles, in radians. They go different ways, so the view does not slide as one.
    private static let start: [Double] = [0, 1.7, 3.1, 4.4]
    private static let travel: [Double] = [7.5, -6.5, 7.0, -8.0]

    func body(content: Content) -> some View {
        let reach = Float(Self.reach * stir)
        let phase = zip(Self.start, Self.travel).map { Float($0 + $1 * (1 - stir)) }
        content.visualEffect { content, view in
            content.distortionEffect(
                ShaderLibrary.bannerFlow(
                    .float2(view.size),
                    .float4(phase[0], phase[1], phase[2], phase[3]),
                    .float(reach)
                ),
                maxSampleOffset: Self.maxOffset,
                isEnabled: reach > 0
            )
        }
    }
}
