// Clamps a 2D shadow-space direction onto the active celestial body shape
vec2 clampCelestialShape(in vec2 p){
    #if WORLD_CELESTIAL == 2
        // Black hole: hollow accretion ring at radius WORLD_CELESTIAL_SIZE
        float lenSq = lengthSquared(p);
        return lenSq > 1e-9 ? p * (WORLD_CELESTIAL_SIZE * inversesqrt(lenSq)) : vec2(WORLD_CELESTIAL_SIZE, 0.0);
    #elif SUN_MOON_TYPE == 0
        // Squircle (matches skyRender.glsl L3 norm)
        vec2 absP = abs(p);
        return p * min(1.0, WORLD_CELESTIAL_SIZE * pow(max(dot(absP * absP, absP), 1e-9), -0.33333333));
    #elif SUN_MOON_TYPE == 1
        // Round disc (matches skyRender.glsl L2 norm)
        return p * min(1.0, WORLD_CELESTIAL_SIZE * inversesqrt(max(lengthSquared(p), 1e-9)));
    #else
        // Square (SUN_MOON_TYPE == 2 Vanilla and SUN_MOON_TYPE == 3 Square)
        return clamp(p, -WORLD_CELESTIAL_SIZE, WORLD_CELESTIAL_SIZE);
    #endif
}

// Shadow-space Most Representative Point (MRP) with 1-step max-(N . H) refinement
// Based on Brian Karis's Representative Point method (SIGGRAPH 2013):
// https://blog.selfshadow.com/publications/s2013-shading-course/karis/s2013_pbs_epic_notes_v2.pdf
// Max-(N . H) grazing-angle refinement inspired by Guerrilla Games (Decima Engine, SIGGRAPH 2017):
// https://www.guerrilla-games.com/read/decima-engine-advances-in-lighting-and-aa
float getShapeNoHSquared(in vec3 Ns, in vec3 Vs, in float NV){
    // Initial Karis MRP point from mirror reflection XY in shadow space
    vec2 c0 = clampCelestialShape((2.0 * NV) * Ns.xy - Vs.xy);
    vec3 Ls0 = vec3(c0, sqrt(max(0.0, 1.0 - lengthSquared(c0))));

    float NoH0 = max(0.0, NV + dot(Ns, Ls0));
    float HoH0 = max(2.0 * dot(Vs, Ls0) + 2.0, 1e-6);
    float NHSqr0 = (NoH0 * NoH0) / HoH0;

    // Early-out if reflection already hits inside the celestial body
    if(NHSqr0 >= 0.9999) return 1.0;

    // One projected ascent step toward max (N . H) removes Karis grazing-angle pinching
    vec3 W = HoH0 * Ns - NoH0 * Vs;
    float wLenSq = lengthSquared(W);
    vec2 Wxy = wLenSq > 1e-9 ? W.xy * inversesqrt(wLenSq) : c0;

    vec2 c1 = clampCelestialShape(Wxy);
    vec3 Ls1 = vec3(c1, sqrt(max(0.0, 1.0 - lengthSquared(c1))));

    float NoH1 = max(0.0, NV + dot(Ns, Ls1));
    float HoH1 = max(2.0 * dot(Vs, Ls1) + 2.0, 1e-6);

    return min(1.0, max(NHSqr0, (NoH1 * NoH1) / HoH1));
}

// Modified fast specular BRDF
// Thanks for LVutner#5199 for sharing his code!
vec3 getSpecularBRDF(in vec3 V, in vec3 N, in vec3 albedo, in float NL, in float NV, in float metallic, in float smoothness){
    // Clamp NV non-negative for normal-mapped grazing surfaces
    float clampedNV = max(NV, 1e-4);

    // Transform N and V to shadow space (Ns.z is already NL, Vs.z is VoL)
    vec3 Ns = vec3(
        dot(N, vec3(shadowModelView[0].x, shadowModelView[1].x, shadowModelView[2].x)),
        dot(N, vec3(shadowModelView[0].y, shadowModelView[1].y, shadowModelView[2].y)),
        NL
    );
    vec3 Vs = mat3(shadowModelView) * V;

    // Light dot halfway vector derived directly from VoL = Vs.z (avoids fastNormalize(L + V) and V == -L NaN)
    float LH = sqrt(max(0.0, Vs.z * 0.5 + 0.5));

    // Roughness remapping
    float roughness = 1.0 - smoothness;
    float alphaSqrd = squared(roughness * roughness);

    // Determines the shape of (N . H)^2 to match the celestial body shape
    float NHSqr = getShapeNoHSquared(Ns, Vs, clampedNV);

    // Distribution + merged LVutner visibility: 1 / (LH + 1 / roughness) == roughness / (LH * roughness + 1)
    const float invPi = 1.0 / PI;
    float denominator = squared(NHSqr * (alphaSqrd - 1.0) + 1.0);
    float distribution = (smoothness * alphaSqrd * roughness * saturate(NL * 16.0) * invPi) / (denominator * (LH * roughness + 1.0));

    // Rain occlusion (kept pre-clamp to imitate an over-exposed HDR sun/moon)
    #if WORLD_WEATHER == 1
        distribution *= 1.0 - rainStrength;
    #endif

    // Calculate and apply fresnel and return final specular
    float cosTheta = exp2(-9.28 * LH);
    float oneMinusCosTheta = 1.0 - cosTheta;

    if(metallic <= 0.9){
        float basicFresnel = cosTheta + metallic * oneMinusCosTheta;
        return vec3(min(1.0, basicFresnel * distribution));
    }

    vec3 metallicFresnel = cosTheta + albedo * oneMinusCosTheta;
    return min(vec3(1), metallicFresnel * distribution);
}