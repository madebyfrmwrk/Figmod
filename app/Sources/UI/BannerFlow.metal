#include <SwiftUI/SwiftUI_Metal.h>

using namespace metal;

/// Where each point of the home banner's glow is drawn from: a little way off, by four waves
/// that cross it, each its own way. They are 220 to 280 points long, so the rim swells in one
/// place and thins in the next, and they bend one another, so no swell keeps its shape.
/// `phase` is how far each wave has come, in radians, and `reach` how far one moves the glow,
/// in points. Nothing is drawn from past the banner's edge: the edge is, again.
[[ stitchable ]] float2 bannerFlow(float2 position, float2 size, float4 phase, float reach) {
    float a = sin(dot(position, float2(0.021, 0.009)) + phase.x);
    float b = sin(dot(position, float2(-0.012, 0.026)) + phase.y + a);
    float c = sin(dot(position, float2(0.015, -0.019)) + phase.z);
    float d = sin(dot(position, float2(-0.026, -0.007)) + phase.w + c);
    float2 source = position + reach * float2(a + 0.5 * d, c + 0.5 * b);
    return clamp(source, float2(0.5), size - 0.5);
}
