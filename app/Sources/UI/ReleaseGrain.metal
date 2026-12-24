#include <metal_stdlib>
using namespace metal;

// Grain over the ground of a release's hero (`ReleaseHero`): each pixel of a 2x display a
// little lighter or darker than it was, by its place alone, so it is still. Without it the
// ground's dark gradients show their steps.
[[ stitchable ]] half4 releaseGrain(float2 position, half4 color, float strength) {
    float2 pixel = floor(position * 2.0);
    float noise = fract(sin(dot(pixel, float2(12.9898, 78.233))) * 43758.5453);
    return half4(color.rgb + half3((noise - 0.5) * strength) * color.a, color.a);
}
