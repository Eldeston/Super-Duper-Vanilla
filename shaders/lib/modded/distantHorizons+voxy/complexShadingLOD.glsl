vec4 complexShadingLOD(in dataPBR material, in vec2 lmCoord, in vec3 eyePlayerPos){
    // Get sky light squared
    float skyLightSquared = squared(lmCoord.y);
    // Sky dampening factor
    float skyDampening = skyLightSquared * 0.5;

    // Sky occlussion factor, invert if light is unavailable
    #if WORLD_LIGHT == 1
        float skyOcclussion = material.normal.y * (1.0 - skyDampening) + skyDampening;
    #else
        float skyOcclussion = -material.normal.y * (1.0 - skyDampening) + skyDampening;
    #endif

    // Calculate ambient lighting first
    vec3 totalIllumination = vec3(toLinear(AMBIENT_LIGHTING + nightVision * 0.5));

    // Calculate block light
    totalIllumination += toLinear((lightmapCurve(lmCoord.x) * 1.25) * blockLightColor);

    // Get view direction
    vec3 viewDir = -fastNormalize(eyePlayerPos);

    #if WORLD_LIGHT == 1
        // Get light color
        vec3 lightCol = worldLightColor();

        float NLZ = dot(material.normal, vec3(shadowModelView[0].z, shadowModelView[1].z, shadowModelView[2].z));
        // also equivalent to:
        // vec3(0, 0, 1) * mat3(shadowModelView) = vec3(shadowModelView[0].z, shadowModelView[1].z, shadowModelView[2].z)
        // shadowLightPosition is broken in other dimensions. The current is equivalent to:
        // (mat3(gbufferModelViewInverse) * shadowLightPosition + gbufferModelViewInverse[3].xyz) * 0.01

        bool isShadow = NLZ > 0;

        // Calculate fake shadows
        float shdFactor = cubed(cubed(skyLightSquared)) * shdFade;

        float dirLight = isShadow ? NLZ : 0.0;

        vec3 shdCol = vec3(shdFactor * dirLight);

        if(material.ss > 0){
            // Approximate subsurface scattering shadowing
            shdCol = getSubSurfaceShd(material.albedo.rgb, saturate(NLZ * 2.0 + 0.67) * shdFactor);

            // Normalize the shadow color for subsurface scattering
            vec3 shadowTint = shdCol / (0.015625 + maxOf(shdCol)) - shdCol;
            // Get the subsurface scattering transmitted light
            float transmittance = exp2(dot(vec3(shadowModelView[0].z, shadowModelView[1].z, shadowModelView[2].z), -viewDir) * 20.0 - 20.0) * material.ss;
            // To give more light concentration at the point of light
            shdCol += transmittance * shadowTint;
        }

        #if WORLD_WEATHER == 1
            // Approximate rain diffusing light shadow
            float rainDiffuseAmount = rainStrength * 0.5;
            shdCol *= 1.0 - rainDiffuseAmount;

            shdCol += rainDiffuseAmount * skyLightSquared * (1.0 - shdFade);
        #endif

        // Calculate and add shadow diffuse
        totalIllumination += lightCol * shdCol;

        // Light contributes to sky factor
        skyOcclussion = max(skyOcclussion, NLZ * shdFade);
    #endif

    totalIllumination += (worldSkyColor() + lightningFlash) * (skyOcclussion * 0.5 + 0.5) * skyLightSquared;

    // Modified version of BSL's reflection PBR calculation
    // vec3 fresnel = (F0 + (1.0 - F0) * cosTheta) * smoothness
    // Fresnel calculation derived and optimized from this equation
    float NV = dot(material.normal, viewDir);
    float smoothCosTheta = NV > 0 ? exp2(-9.28 * NV) * material.smoothness : material.smoothness;
    float oneMinusCosTheta = material.smoothness - smoothCosTheta;

    // Hubba dubbah (reduce diffuse according to relfectance calculation)
    if(material.metallic <= 0.9) totalIllumination *= 1.0 - (smoothCosTheta + material.metallic * oneMinusCosTheta);
    else totalIllumination *= 1.0 - material.smoothness;

    // Apply emissives
    totalIllumination += material.emissive * EMISSIVE_INTENSITY;

    vec4 totalLighting = vec4(material.albedo.rgb * totalIllumination, material.albedo.a);

    #if WORLD_LIGHT == 1 && defined SPECULAR_HIGHLIGHTS
        if(isShadow && material.smoothness > 0.0){
            // Get specular GGX
            vec3 specCol = getSpecularBRDF(viewDir, material.normal, material.albedo.rgb, NLZ, NV, material.metallic, material.smoothness) * shdCol;
            totalLighting.rgb += sunMoonIntensitySqrd * specCol * toSRGB(lightCol);
            if(material.albedo.a < 1) totalLighting.a = max(maxOf(specCol), totalLighting.a);
        }
    #endif

    return totalLighting;
}