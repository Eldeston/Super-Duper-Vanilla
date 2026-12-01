#if WORLD_LIGHT == 1 && defined SHADOW_MAPPING
    vec3 getShdMapping(in vec3 albedo, in vec3 normal, in vec2 lmCoord, in float NLZ, in float parallaxShd, in float ss, in float ambient, in bool isShadow, in bool isSubSurface){
        if(!isShadow && !isSubSurface) return vec3(0);

        vec3 feetPlayerPos = vertexFeetPlayerPos;

        #ifdef ENTITIES
            // Fixes boats having water shadows inside them
            // Not the best fix for a water leak in a boat
            if(entityId == 10133) feetPlayerPos.y += 0.2;
        #endif

        // Get shadow pos
        vec3 shdPos = vec3(shadowProjection[0].x, shadowProjection[1].y, shadowProjection[2].z) * (mat3(shadowModelView) * feetPlayerPos + shadowModelView[3].xyz);
        shdPos.z += shadowProjection[3].z;

        // Apply shadow distortion and transform to shadow screen space
        float distortShape = getDistortShape(shdPos.xy);
        shdPos = getShdDistort(shdPos, distortShape);

        // Hand doesn't need the bias as it is squished and close to the camera so we can totally skip it
        #if !defined HAND && !defined HAND_WATER
            // Normal offset in shadow map pixels
            const float BIAS_FACTOR = shadowMapPixelSize * 2.0;
            // Distortion error multiplier
            const float DISTORT_ERROR = shadowMapPixelSize * 64.0;

            // Since we already have NLZ, we just need NLX and NLY to complete the shadow normal. mat3(shadowModelView) * normal
            float NLX = dot(normal, vec3(shadowModelView[0].x, shadowModelView[1].x, shadowModelView[2].x));
            float NLY = dot(normal, vec3(shadowModelView[0].y, shadowModelView[1].y, shadowModelView[2].y));

            float sqrdNLZ = abs(NLZ) * NLZ;
            // This is for reducing "shadow leaking"
            float sinNL = sqrt(1.0 - max(sqrdNLZ, 0.0));
            // In this equation, Z accounts for the distortion error only, XY only handles the slope-normal bias
            float slopeZ = distortShape * NLZ * DISTORT_ERROR;

            // Offset xy in pixel offsets, while the Z accounts for the distortion error
            shdPos += vec3(vec2(NLX, NLY) * sinNL * BIAS_FACTOR, slopeZ * shadowProjection[2].z);
        #endif

        // Shadow horizon fade
        float shdFactor = shdFade;

        #if defined PARALLAX_OCCLUSION && defined PARALLAX_SHADOW
            // POM shadows
            shdFactor *= parallaxShd;
        #endif

        #if defined TERRAIN || defined WATER
            // Cave light leak fix
            if(isEyeInWater == 0) shdFactor *= min(1.0, (lmCoord.y + eyeBrightFact) * 16.0);
        #endif

        // Removes the extra blobs at the edges occurring from shadow distortion
        if(shdPos.x < 0 || shdPos.x > 1 || shdPos.y < 0 || shdPos.y > 1){
            // Apply fake shadows using lightmaps
            shdFactor *= squared(cubed(cubed(lmCoord.y)));

            if(!isSubSurface) return vec3(shdFactor * NLZ);

            // Approximate subsurface scattering shadowing
            float approxShd = cubed(1.0 - (NLZ * 0.5 + 0.5) * shdFactor) * 5.0;
            vec3 approxCol = (-approxShd * maxOf(albedo)) / albedo;

            return NLZ * (1.0 - ss) + exp2(approxCol);
        }

        // Sample shadows, reduce whenever possible
        #ifdef SHADOW_FILTER
            // Dithering with interleaved gradient noise
            #if ANTI_ALIASING >= 2
                float dither = IGN(gl_FragCoord.xy, frameCounter);
            #else
                float dither = IGN(gl_FragCoord.xy);
            #endif

            // Multiply by TAU to get a full rotation
            dither *= TAU;

            // Use more samples for subsurface scattering
            if(isSubSurface){
                #ifdef SUBSURFACE_SCATTERING
                    // Calculate the offset size based on the subsurface scattering material
                    float subSurfaceFactor = 1.0 - ss;
                    // Shadows in the direction of the light should be as sharp as normal shadows
                    if(isShadow) subSurfaceFactor = min(NLZ * 16.0 + subSurfaceFactor, 1.0);
                    // Switch between 1 block unit and shadow map pixel offset for shadows
                    float offSetSize = mix(shadowDistanceInv, shadowMapPixelSize, subSurfaceFactor);
                    // Sample the shadow map with the offset size and dither
                    vec3 shdCol = getShdCol(shdPos, dither, offSetSize, 4u) * shdFactor;
                #else
                    #if ANTI_ALIASING >= 2
                        vec3 shdCol = getShdCol(shdPos, dither, shadowMapPixelSize, 1u) * shdFactor;
                    #else
                        vec3 shdCol = getShdCol(shdPos, dither, shadowMapPixelSize, 2u) * shdFactor;
                    #endif
                #endif

                // Calculate the subsurface shadow color based on albedo
                vec3 albedoCoEff = (5.0 * maxOf(albedo)) / albedo;
                // Normalize the shadow color and apply shdFactor
                vec3 shadowTint = shdCol / (0.0001 + maxOf(shdCol));

                // Calculate the shadow color with an extinction coefficient based on the albedo
                // Fix nan issues (?) when a subsurface item is behind a transparent object
                return max(vec3(0), exp2((shdCol - 1.0) * albedoCoEff)) * shadowTint;
            }

            // Apply diffuse shadowing for non-subsurface scattering materials
            #if ANTI_ALIASING >= 2
                return getShdCol(shdPos, dither, shadowMapPixelSize, 1u) * (shdFactor * NLZ);
            #else
                return getShdCol(shdPos, dither, shadowMapPixelSize, 2u) * (shdFactor * NLZ);
            #endif
        #else
            // Use more samples for subsurface scattering
            if(isSubSurface){
                vec3 shdCol = getShdCol(shdPos) * ((NLZ * 0.5 + 0.5) * shdFactor);
                // Calculate the subsurface shadow color based on albedo
                vec3 albedoCoEff = (5.0 * maxOf(albedo)) / albedo;
                // Normalize the shadow color and apply shdFactor
                vec3 shadowTint = shdCol / (0.0001 + maxOf(shdCol));

                // Calculate the shadow color with an extinction coefficient based on the albedo
                return exp2((shdCol - 1.0) * albedoCoEff) * shadowTint;
            }

            return getShdCol(shdPos) * (shdFactor * NLZ);
        #endif
    }
#endif

vec4 complexShadingForward(in dataPBR material, in vec2 lmCoord, in vec3 feetPlayerPos){
    // Get sky light squared
    float skyLightSquared = squared(lmCoord.y);

    // Calculate sky diffusion first, begining with the sky itself
    // Occlude the appled sky and thunder flash calculation by sky light amount
    vec3 totalIllumination = (worldSkyColor() + lightningFlash) * skyLightSquared;

    // Calculate ambient lightning
    totalIllumination += toLinear(AMBIENT_LIGHTING + nightVision * 0.5);

    #if defined DIRECTIONAL_LIGHTMAPS && (defined TERRAIN || defined WATER)
        vec3 dirLightMapPos = fastNormalize(dFdx(feetPlayerPos) * dFdx(lmCoord.x) + dFdy(feetPlayerPos) * dFdy(lmCoord.x));
        float dirLightMap = min(1.0, max(0.0, dot(dirLightMapPos, material.normal)) * lightmapCurve(lmCoord.x) * DIRECTIONAL_LIGHTMAP_STRENGTH + lmCoord.x);

        // Calculate block light
        totalIllumination += toLinear((lightmapCurve(dirLightMap) * (1.0 + float(material.emissive == 0.0) * 0.25)) * blockLightColor);
    #else
        // Calculate block light
        totalIllumination += toLinear((lightmapCurve(lmCoord.x) * (1.0 + float(material.emissive == 0.0) * 0.25)) * blockLightColor);
    #endif

    // Apply baked ambient occlussion
    totalIllumination *= material.ambient;

    // Get view direction
    vec3 viewDir = -fastNormalize(feetPlayerPos);

    #if WORLD_LIGHT == 1
        // Get light color
        vec3 lightCol = worldLightColor();

        // also equivalent to:
        // vec3(0, 0, 1) * mat3(shadowModelView) = vec3(shadowModelView[0].z, shadowModelView[1].z, shadowModelView[2].z)
        // shadowLightPosition is broken in other dimensions. The current is equivalent to:
        // (mat3(gbufferModelViewInverse) * shadowLightPosition + gbufferModelViewInverse[3].xyz) * 0.01
        float NLZ = dot(material.normal, vec3(shadowModelView[0].z, shadowModelView[1].z, shadowModelView[2].z));

        bool isShadow = NLZ > 0;
        bool isSubSurface = material.ss > 0;

        #ifdef SHADOW_MAPPING
            // If the area isn't shaded, apply shadow mapping
            vec3 shdCol = getShdMapping(material.albedo.rgb, material.normal, lmCoord, NLZ, material.parallaxShd, material.ss, material.ambient, isShadow, isSubSurface);
        #else
            // Calculate fake shadows
            float shdFactor = squared(cubed(cubed(lmCoord.y))) * shdFade;

            #if defined PARALLAX_OCCLUSION && defined PARALLAX_SHADOW
                shdFactor *= material.parallaxShd;
            #endif

            float dirLight = isShadow ? NLZ : 0.0;

            vec3 shdCol = vec3(shdFactor * dirLight);

            if(isSubSurface){
                // Approximate subsurface scattering shadowing
                float approxShd = cubed(1.0 - (NLZ * 0.5 + 0.5) * shdFactor) * 5.0;
                vec3 approxCol = (-approxShd * maxOf(material.albedo.rgb)) / material.albedo.rgb;

                shdCol = dirLight * (1.0 - material.ss) + exp2(approxCol);
            }
        #endif

        if(isSubSurface){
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

            shdCol += rainDiffuseAmount * material.ambient * skyLightSquared * (1.0 - shdFade);
        #endif

        // Calculate and add shadow diffuse
        totalIllumination += lightCol * shdCol;
    #endif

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
        if(isShadow){
            // Get specular GGX
            vec3 specCol = getSpecularBRDF(viewDir, material.normal, material.albedo.rgb, NLZ, NV, material.metallic, material.smoothness) * shdCol;
            totalLighting.rgb += sunMoonIntensitySqrd * specCol * toSRGB(lightCol);
            if(material.albedo.a < 1) totalLighting.a = max(maxOf(specCol), totalLighting.a);
        }
    #endif

    return totalLighting;
}