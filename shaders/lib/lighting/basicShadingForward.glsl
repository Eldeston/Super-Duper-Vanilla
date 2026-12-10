#if WORLD_LIGHT == 1 && defined SHADOW_MAPPING
    vec3 getShdMapping(in vec2 lmCoord){
        // Apply shadow distortion and transform to shadow screen space
        vec3 shdPos = getShdDistort(vertexShdPos);

        // Shadow horizon fade
        float shdFactor = shdFade;

        // Cave light leak fix
        if(isEyeInWater == 0) shdFactor *= min(1.0, (lmCoord.y + eyeBrightFact) * 16.0);

        // Removes the extra blobs at the edges occurring from shadow distortion
        if(shdPos.x < 0 || shdPos.x > 1 || shdPos.y < 0 || shdPos.y > 1){
            // Apply fake shadows using lightmaps
            return vec3(squared(cubed(cubed(lmCoord.y))) * shdFactor);
        }

        // Sample shadows
        #ifdef SHADOW_FILTER
            // Dithering with interleaved gradient noise
            #if ANTI_ALIASING >= 2
                float dither = IGN(gl_FragCoord.xy, frameCounter);
            #else
                float dither = IGN(gl_FragCoord.xy);
            #endif

            // Multiply by TAU to get a full rotation
            dither *= TAU;

            return getShdCol(shdPos, dither, shadowMapPixelSize, 1u) * shdFactor;
        #else
            return getShdCol(shdPos) * shdFactor;
        #endif
    }
#endif

vec3 basicShadingForward(in vec3 albedo, in vec2 lmCoord){
    // Get sky light squared
    float skyLightSquared = squared(lmCoord.y);

    // Calculate ambient lighting first
    vec3 totalIllumination = vec3(toLinear(AMBIENT_LIGHTING + nightVision * 0.5));

    // Calculate block light
    totalIllumination += toLinear((lightmapCurve(lmCoord.x) * 1.25) * blockLightColor);

    // Occlude the applied sky and thunder flash calculation by sky light amount
    totalIllumination += (worldSkyColor() + lightningFlash) * skyLightSquared;

    #if WORLD_LIGHT == 1
        #ifdef SHADOW_MAPPING
            // Apply shadow mapping
            vec3 shdCol = getShdMapping(lmCoord);
        #else
            // Calculate fake shadows
            float shdCol = squared(cubed(cubed(lmCoord.y))) * shdFade;
        #endif

        #if WORLD_WEATHER == 1
            // Approximate rain diffusing light shadow
            float rainDiffuseAmount = rainStrength * 0.5;
            shdCol *= 1.0 - rainDiffuseAmount;

            shdCol += rainDiffuseAmount * skyLightSquared * (1.0 - shdFade);
        #endif

        // Calculate and add shadow diffuse
        totalIllumination += worldLightColor() * shdCol;
    #endif

    // Return final result
    return albedo * totalIllumination;
}