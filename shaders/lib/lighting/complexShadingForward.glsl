#if WORLD_LIGHT == 1 && defined SHADOW_MAPPING
    vec3 getShdMapping(in vec3 albedo, in vec3 normal, in vec2 lmCoord, in float skyLightSquared, in float NLZ, in float parallaxShd, in float ss, in float ambient, in bool isShadow, in bool isSubSurface){
        if(!isShadow && !isSubSurface) return vec3(0);

        vec3 feetPlayerPos = vertexEyePlayerPos + gbufferModelViewInverse[3].xyz;

        #ifdef ENTITIES
            // Fixes boats having water shadows inside them
            // Not the best fix for a water leak in a boat
            if(entityId == 20001) feetPlayerPos.y += 0.2;
        #endif

        // Get shadow pos
        vec3 shdPos = vec3(shadowProjection[0].x, shadowProjection[1].y, shadowProjection[2].z) * (mat3(shadowModelView) * feetPlayerPos + shadowModelView[3].xyz);
        shdPos.z += shadowProjection[3].z;

        // Apply shadow distortion and transform to shadow screen space
        float distortShape = getDistortShape(shdPos.xy);
        shdPos = getShdDistort(shdPos, distortShape);

        // Hand doesn't need the bias as it is squished and close to the camera so we can totally skip it
        #if !defined HAND && !defined HAND_WATER
            // Normal offset in shadow map pixels, 2 to account for the PCF and hardware filtering
            const float BIAS_FACTOR = shadowMapPixelSize * 2.0;

            // Since we already have NLZ, we just need NLX and NLY to complete the shadow normal. mat3(shadowModelView) * normal
            float NLX = dot(normal, vec3(shadowModelView[0].x, shadowModelView[1].x, shadowModelView[2].x));
            float NLY = dot(normal, vec3(shadowModelView[0].y, shadowModelView[1].y, shadowModelView[2].y));

            // Calculate the derived slope
            float baseBias = (abs(NLX) + abs(NLY)) * BIAS_FACTOR;
            // Apply distortion error scaled by the Z depth scale
            float slopeZ = 2.0 * baseBias * squared(distortShape) * (shadowProjection[2].z * shadowDistance);

            // Core normal offset +addional distortion error bias
            shdPos += vec3(vec2(NLX, NLY) * baseBias, NLZ * (slopeZ + shadowProjection[2].z * shadowDistanceInv * 0.1));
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
            shdFactor *= cubed(cubed(skyLightSquared));

            if(!isSubSurface) return vec3(shdFactor * NLZ);

            // Approximate subsurface scattering shadowing
            return getSubSurfaceShd(albedo, saturate(NLZ * 2.0 + 0.67) * shdFactor);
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
                    if(isShadow) subSurfaceFactor = min(NLZ * 16.0 + subSurfaceFactor, 1);
                    // Switch between 1 block unit and shadow map pixel offset for shadows
                    float offSetSize = mix(shadowDistanceInv, shadowMapPixelSize, subSurfaceFactor);
                    // Sample the shadow map with colors and solids seperately with the offset size and dither
                    vec4 shdColVis = getShdColVis(shdPos, dither, offSetSize, 4u);
                #else
                    #if ANTI_ALIASING >= 2
                        vec4 shdColVis = getShdColVis(shdPos, dither, shadowMapPixelSize, 1u);
                    #else
                        vec4 shdColVis = getShdColVis(shdPos, dither, shadowMapPixelSize, 2u);
                    #endif
                #endif

                // Wrapped lighting dims faces turned away from the light
                return getSubSurfaceShd(albedo, shdColVis * shdFactor);
            }

            // Apply diffuse shadowing for non-subsurface scattering materials
            #if ANTI_ALIASING >= 2
                return getShdCol(shdPos, dither, shadowMapPixelSize, 1u) * (shdFactor * NLZ);
            #else
                return getShdCol(shdPos, dither, shadowMapPixelSize, 2u) * (shdFactor * NLZ);
            #endif
        #else
            // Approximate subsurface scattering
            if(isSubSurface){
                // Sample the shadow map with colors and solids seperately
                vec4 shdColVis = getShdColVis(shdPos);
                // Approximating the additional diffuse shading for SSS
                shdColVis.a *= min(abs(NLZ * 2.0 + 0.67), 1);
                // Wrapped lighting dims faces turned away from the light
                return getSubSurfaceShd(albedo, shdColVis * shdFactor);
            }

            // Apply diffuse shadowing for non-subsurface scattering materials
            return getShdCol(shdPos) * (shdFactor * NLZ);
        #endif
    }
#endif

vec4 complexShadingForward(in dataPBR material, in vec2 lmCoord, in vec3 eyePlayerPos){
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

    #if defined DIRECTIONAL_LIGHTMAPS && (defined TERRAIN || defined WATER)
        vec3 dirLightMapPos = fastNormalize(dFdx(eyePlayerPos) * dFdx(lmCoord.x) + dFdy(eyePlayerPos) * dFdy(lmCoord.x));
        float dirLightMap = min(1.0, max(0.0, dot(dirLightMapPos, material.normal)) * lightmapCurve(lmCoord.x) * DIRECTIONAL_LIGHTMAP_STRENGTH + lmCoord.x);

        // Calculate block light
        totalIllumination += toLinear((lightmapCurve(dirLightMap) * (1.0 + float(material.emissive == 0.0) * 0.25)) * blockLightColor);
    #else
        // Calculate block light
        totalIllumination += toLinear((lightmapCurve(lmCoord.x) * (1.0 + float(material.emissive == 0.0) * 0.25)) * blockLightColor);
    #endif

    // Get view direction
    vec3 viewDir = -fastNormalize(eyePlayerPos);

    #if WORLD_LIGHT == 1
        // also equivalent to:
        // vec3(0, 0, 1) * mat3(shadowModelView) = vec3(shadowModelView[0].z, shadowModelView[1].z, shadowModelView[2].z)
        // shadowLightPosition is broken in other dimensions. The current is equivalent to:
        // (mat3(gbufferModelViewInverse) * shadowLightPosition + gbufferModelViewInverse[3].xyz) * 0.01
        float NLZ = dot(material.normal, vec3(shadowModelView[0].z, shadowModelView[1].z, shadowModelView[2].z));

        bool isShadow = NLZ > 0;
        bool isSubSurface = material.ss > 0;

        // Light contributes to sky factor
        skyOcclussion = max(skyOcclussion, NLZ * shdFade);
    #endif

    // Occlude the appled sky and thunder flash calculation by sky light amount
    totalIllumination += (worldSkyColor() + lightningFlash) * (skyOcclussion * 0.5 + 0.5) * skyLightSquared;

    // Apply baked ambient occlussion
    totalIllumination *= material.ambient;

    #if WORLD_LIGHT == 1
        // Get light color
        vec3 lightCol = worldLightColor();

        #ifdef SHADOW_MAPPING
            // If the area isn't shaded, apply shadow mapping
            vec3 shdCol = getShdMapping(material.albedo.rgb, material.normal, lmCoord, skyLightSquared, NLZ, material.parallaxShd, material.ss, material.ambient, isShadow, isSubSurface);
        #else
            // Calculate fake shadows
            float shdFactor = cubed(cubed(skyLightSquared)) * shdFade;

            #if defined PARALLAX_OCCLUSION && defined PARALLAX_SHADOW
                shdFactor *= material.parallaxShd;
            #endif

            float dirLight = isShadow ? NLZ : 0.0;

            vec3 shdCol = vec3(shdFactor * dirLight);

            // Approximate subsurface scattering shadowing
            if(isSubSurface) shdCol = getSubSurfaceShd(material.albedo.rgb, saturate(NLZ * 2.0 + 0.67) * shdFactor);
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
        if(isShadow && material.smoothness > 0.0){
            // Get specular GGX
            vec3 specCol = getSpecularBRDF(viewDir, material.normal, material.albedo.rgb, NLZ, NV, material.metallic, material.smoothness) * shdCol;
            totalLighting.rgb += sunMoonIntensitySqrd * specCol * toSRGB(lightCol);
            if(material.albedo.a < 1) totalLighting.a = max(maxOf(specCol), totalLighting.a);
        }
    #endif

    return totalLighting;
}