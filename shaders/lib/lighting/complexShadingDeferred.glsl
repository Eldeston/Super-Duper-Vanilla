vec3 complexShadingDeferred(in vec3 sceneCol, in vec3 screenPos, in vec3 viewPos, in vec3 feetPlayerPos, in vec3 normal, in vec3 albedo, in ivec2 screenTexelCoord, in float viewDotInvSqrt, in float metallic, in float smoothness, in bool realSky){
    #if defined ROUGH_REFLECTIONS || defined SSGI
        #if ANTI_ALIASING >= 2
            vec2 ditherBN = fract(getRng2(screenTexelCoord & 255) + frameFract);
        #else
            vec2 ditherBN = getRng2(screenTexelCoord & 255);
        #endif

        vec3 noiseUnitVector = generateUnitVector(ditherBN);
    #endif

    #if defined SSR || defined SSGI
        #if ANTI_ALIASING >= 2
            float ditherIGN = IGN(screenTexelCoord, frameCounter);
        #else
            float ditherIGN = IGN(screenTexelCoord, 0);
        #endif
    #endif

    // Calculate SSGI
    #ifdef SSGI
        // Get SSGI screen coordinates
        vec3 SSGIcoord = rayTraceScene(screenPos, viewPos, generateCosineVector(normal, noiseUnitVector), ditherIGN);
        bool isSkyRadiance = SSGIcoord.z == 1;

        // If sky don't do SSGI
        #ifdef PREVIOUS_FRAME
            if(!isSkyRadiance) sceneCol += albedo * texelFetch(colortex5, ivec2(getPrevScreenCoord(SSGIcoord.xy * vec2(pixelWidth, pixelHeight)) * vec2(viewWidth, viewHeight)), 0).rgb;
        #else
            if(!isSkyRadiance) sceneCol += albedo * texelFetch(colortex0, ivec2(SSGIcoord.xy), 0).rgb;
        #endif
    #endif

    // If smoothness less than a certain threshold, exit immediately
    if(smoothness < 0.1) return sceneCol;

    #ifdef ROUGH_REFLECTIONS
        // Rough the normals with noise
        normal = generateCosineVector(normal, noiseUnitVector * (squared(1.0 - smoothness) * 0.5));
    #endif

    vec3 nViewPos = viewPos * viewDotInvSqrt;

    // Get reflected view direction
    // reflect(direction, normal) = direction - 2.0 * dot(normal, direction) * normal
    float NV = dot(normal, -nViewPos);
    vec3 reflectViewDir = nViewPos + (2.0 * NV) * normal;
    vec3 reflectPlayerDir = mat3(gbufferModelViewInverse) * reflectViewDir;

    // Calculate SSR and sky reflections
    #ifdef SSR
        // Get SSR screen coordinates
        vec3 SSRCoord = rayTraceScene(screenPos, viewPos, reflectViewDir, ditherIGN);
        // Check if sky reflection has been hit
        bool isSkyReflection = SSRCoord.z == 1;

        #ifdef DISTANT_HORIZONS
            if(realSky) isSkyReflection = true;
        #endif

        // Fake reflections, also helps with improving reflection quality
        if(isSkyReflection){
            // Using the original ray direction, get the reflected ray and increase its length
            vec3 reflectDirF = viewPos + reflectViewDir * borderFar;

            // This masks only the reflections in view
            if(reflectDirF.z < viewPos.z){
                vec2 SSRDH = getScreenCoord(gbufferProjection, reflectDirF) * vec2(viewWidth, viewHeight);
                float depthSSRDH = getDepthTex(ivec2(SSRDH));

                if(SSRDH.x >= 0 && SSRDH.x <= viewWidth && SSRDH.y >= 0 && SSRDH.y <= viewHeight && depthSSRDH != 1){
                    isSkyReflection = false;
                    SSRCoord = vec3(SSRDH, depthSSRDH);
                }
            }
        }

        #ifdef PREVIOUS_FRAME
            // Get reflections and check for sky
            vec3 reflectCol = isSkyReflection ? getSkyReflection(feetPlayerPos, reflectPlayerDir) : texelFetch(colortex5, ivec2(getPrevScreenCoord(SSRCoord.xy * vec2(pixelWidth, pixelHeight)) * vec2(viewWidth, viewHeight)), 0).rgb;
        #else
            // Get reflections and check for sky
            vec3 reflectCol = isSkyReflection ? getSkyReflection(feetPlayerPos, reflectPlayerDir) : texelFetch(colortex0, ivec2(SSRCoord.xy), 0).rgb;
        #endif
    #else
        vec3 reflectCol = getSkyReflection(feetPlayerPos, reflectPlayerDir);
    #endif

    // Modified version of BSL's reflection PBR calculation
    // vec3 fresnel = (F0 + (1.0 - F0) * cosTheta) * smoothness
    // Fresnel calculation derived and optimized from this equation
    float smoothCosTheta = NV > 0 ? exp2(-9.28 * NV) * smoothness : smoothness;
    float oneMinusCosTheta = smoothness - smoothCosTheta;

    if(metallic <= 0.9) return sceneCol + reflectCol * (smoothCosTheta + metallic * oneMinusCosTheta);
    return sceneCol + reflectCol * (smoothCosTheta + albedo * oneMinusCosTheta);
}