/*
================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================

    Developed by Eldeston, presented by FlameRender (C) Studios.

    Copyright (C) 2025 Eldeston | FlameRender (C) Studios License


    By downloading this content you have agreed to the license and its terms of use.

================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================
*/

/// Buffer features: TAA jittering, simple shading, and world curvature

/// -------------------------------- /// Vertex Shader /// -------------------------------- ///

#ifdef VERTEX
    flat out int blockId;

    flat out vec2 vertexLightMap;

    flat out vec3 vertexNormal;

    out float vertexViewDist;

    out vec2 waterNoiseUV;
    out vec2 surfaceNoiseUV;

    out vec3 vertexColor;
    out vec3 vertexFeetPlayerPos;
    out vec3 vertexWorldPos;

    uniform vec3 cameraPosition;

    uniform mat4 gbufferModelViewInverse;

    #if ANTI_ALIASING == 2
        uniform int frameMod;

        uniform float pixelWidth;
        uniform float pixelHeight;

        #include "/lib/utility/taaJitter.glsl"
    #endif
    
    void main(){
        // Get block id
        blockId = dhMaterialId;
        // Distant horizons terrain color is stored here
        vertexColor = gl_Color.rgb;

        // Distant horizons lightmap calculation
        #if WORLD_SKYLIGHT == 1
            vertexLightMap = min((gl_MultiTexCoord1.xy - 0.03125) * 1.06666667, vec2(1));
        #else
            vertexLightMap = vec2(min((gl_MultiTexCoord1.x - 0.03125) * 1.06666667, 1.0), WORLD_SKYLIGHT_I);
        #endif

        // Get vertex normal
        vertexNormal = mat3(gbufferModelViewInverse) * (gl_NormalMatrix * fastNormalize(gl_Normal));

        // Get vertex view position
        vec3 vertexViewPos = mat3(gl_ModelViewMatrix) * gl_Vertex.xyz + gl_ModelViewMatrix[3].xyz;
        // Get vertex eye player position
        vec3 vertexEyePlayerPos = mat3(gbufferModelViewInverse) * vertexViewPos;
        // Get vertex feet player position
        vertexFeetPlayerPos = vertexEyePlayerPos + gbufferModelViewInverse[3].xyz;
        // Output view distance
        vertexViewDist = length(vertexViewPos) + 8.0;

        // Get world position
        vertexWorldPos = vertexFeetPlayerPos + cameraPosition;

        // Get water noise uv position
        waterNoiseUV = vertexWorldPos.xz * waterTileSizeInv;
        // Get surface noise uv position
        surfaceNoiseUV = (vertexWorldPos.zy * vertexNormal.x + vertexWorldPos.xz * vertexNormal.y + vertexWorldPos.xy * vertexNormal.z) * 16.0;

        #ifdef WORLD_CURVATURE
            // Apply curvature distortion
            float curvatureOffset = lengthSquared(vertexFeetPlayerPos.xz) * worldCurvatureInv;
            vertexEyePlayerPos.y -= curvatureOffset;
            vertexFeetPlayerPos.y -= curvatureOffset;

            // Convert back to vertex view position
            vertexViewPos = vertexEyePlayerPos * mat3(gbufferModelViewInverse);
        #endif

        // Convert to clip position and output as final position
        // gl_Position = gl_ProjectionMatrix * vertexViewPos;
        gl_Position.xyz = getMatScale(mat3(gl_ProjectionMatrix)) * vertexViewPos;
        gl_Position.z += gl_ProjectionMatrix[3].z;

        gl_Position.w = -vertexViewPos.z;

        #if ANTI_ALIASING == 2
            gl_Position.xy += jitterPos(gl_Position.w);
        #endif
    }
#endif

/// -------------------------------- /// Fragment Shader /// -------------------------------- ///

#ifdef FRAGMENT
    /* RENDERTARGETS: 0,1,2,3 */
    layout(location = 0) out vec4 sceneColOut; // colortex0
    layout(location = 1) out vec3 normalDataOut; // colortex1
    layout(location = 2) out vec3 albedoDataOut; // colortex2
    layout(location = 3) out vec3 materialDataOut; // colortex3

    flat in int blockId;

    flat in vec2 vertexLightMap;

    flat in vec3 vertexNormal;

    in float vertexViewDist;

    in vec2 waterNoiseUV;
    in vec2 surfaceNoiseUV;

    in vec3 vertexColor;
    in vec3 vertexFeetPlayerPos;
    in vec3 vertexWorldPos;

    uniform float far;

    uniform float nightVision;
    uniform float lightningFlash;

    uniform sampler2D depthtex0;

    #ifdef WATER_STYLIZE_ABSORPTION
        uniform int isEyeInWater;
    #endif

    #if defined WATER_STYLIZE_ABSORPTION || defined WATER_FOAM
        uniform float dhNearPlane;

        uniform sampler2D dhDepthTex1;
    #endif

    #if WORLD_DAYCYCLE == 1
        uniform float dayCycle;
    #endif

    #if WORLD_VANILLAFOG == 1
        uniform vec3 fogColor;
    #endif

    #if WORLD_LIGHT == 1
        uniform float shdFade;

        uniform mat4 shadowModelView;

        #if WORLD_WEATHER == 1
            uniform float rainStrength;
        #endif

        #if WORLD_DAYCYCLE == 1
            uniform float twilightPhase;
        #endif

        #include "/lib/lighting/GGX.glsl"
        #include "/lib/dimension/lightAdapter.glsl"
    #endif

    #include "/lib/PBR/dataStructs.glsl"

    #include "/lib/utility/noiseSample.glsl"

    #if defined WATER_NORMAL || defined WATER_NOISE
        uniform float fragmentFrameTime;

        #include "/lib/surface/water.glsl"
    #endif

    #if defined ENVIRONMENT_PBR && WORLD_WEATHER == 1
        uniform float isPrecipitationRain;

        #include "/lib/PBR/enviroPBR.glsl"
    #endif

    #include "/lib/dimension/skyAdapter.glsl"

    #include "/lib/lighting/subsurfaceScattering.glsl"
    #include "/lib/modded/distantHorizons+voxy/complexShadingLOD.glsl"

    void main(){
        // Prevents overdraw
        if(far > vertexViewDist){ discard; return; }

        // Fix for Distant Horizons translucents rendering over real geometry
        if(getDepth(depthtex0, ivec2(gl_FragCoord.xy), 0) != 1.0){ discard; return; }

        // Declare materials
        dataPBR material;
        material.normal = vertexNormal;

        #ifdef DISTANT_HORIZONS_TEXTURES
            if(dh_hasTexture()){
                vec4 rawAlbedo = dh_sampleTexture();
                rawAlbedo.rgb = rawAlbedo.rgb * (rawAlbedo.a * 2.0) + (1.0 - rawAlbedo.a);
                material.albedo = vec4(min(rawAlbedo.rgb * vertexColor, vec3(1)), 1);
            }else{
                vec2 noiseCol = texelFetch(noisetex, ivec2(surfaceNoiseUV) & 255, 0).xy;
                float dhNoise = (noiseCol.x + noiseCol.y) * 0.2 + 0.8;
                material.albedo = vec4(min(vertexColor * dhNoise, vec3(1)), 1);
            }
        #else
            vec2 noiseCol = texelFetch(noisetex, ivec2(surfaceNoiseUV) & 255, 0).xy;
            float dhNoise = (noiseCol.x + noiseCol.y) * 0.2 + 0.8;
            material.albedo = vec4(min(vertexColor * dhNoise, vec3(1)), 1);
        #endif

        #if COLOR_MODE == 1
            material.albedo.rgb = vec3(1);
        #elif COLOR_MODE == 2
            material.albedo.rgb = vec3(0);
        #elif COLOR_MODE == 3
            material.albedo.rgb = vertexColor;
        #endif

        material.smoothness = 0.96; material.emissive = 0.0;
        material.metallic = 0.04; material.porosity = 0.0;
        material.ss = 0.0;
        
        // Currently unused
        material.parallaxShd = 1.0;
        material.ambient = 1.0;

        // If water
        if(blockId == DH_BLOCK_WATER){
            float waterNoise = WATER_BRIGHTNESS;

            #ifdef WATER_NORMAL
                vec4 waterData = H2NWater(waterNoiseUV).xzyw;
                material.normal = fastNormalize(waterData.yxz * vertexNormal.x + waterData.xyz * vertexNormal.y + waterData.xzy * vertexNormal.z);

                #ifdef WATER_NOISE
                    waterNoise *= squared(0.128 + waterData.w * 0.5);
                #endif
            #elif defined WATER_NOISE
                float waterData = getCellNoise(waterNoiseUV);

                waterNoise *= squared(0.128 + waterData * 0.5);
            #endif

            #if defined WATER_STYLIZE_ABSORPTION || defined WATER_FOAM
                // Water color and foam. Fast depth linearization by DrDesten
                float blockDelta = dhNearPlane / (1.0 - gl_FragCoord.z) - dhNearPlane / (1.0 - getDepth(dhDepthTex1, ivec2(gl_FragCoord.xy), 0));
                float blockDepth = clamp(blockDelta, -far, 0) + 0.125;
            #endif

            #ifdef WATER_STYLIZE_ABSORPTION
                if(isEyeInWater == 0){
                    float depthBrightness = min(exp2(blockDepth * 0.25), 1.0);
                    material.albedo.rgb = material.albedo.rgb * (waterNoise * (1.0 - depthBrightness) + depthBrightness);
                    material.albedo.a = fastSqrt(material.albedo.a) * (1.0 - depthBrightness);
                }
                else material.albedo.rgb *= waterNoise;
            #else
                material.albedo.rgb *= waterNoise;
            #endif

            #ifdef WATER_FOAM
                material.albedo = min(vec4(1), material.albedo + min(0.66666667, exp2(blockDepth * 8.0) * 0.66666667));
            #endif
        }

        // Convert to linear space
        material.albedo.rgb = toLinear(material.albedo.rgb);

        #if defined ENVIRONMENT_PBR && WORLD_WEATHER == 1
            if(blockId != DH_BLOCK_WATER) enviroPBR(material, vertexLightMap, vertexNormal, vertexWorldPos);
        #endif

        // Apply simple shading
        sceneColOut = complexShadingLOD(material, vertexLightMap, vertexFeetPlayerPos);
    
        // Write buffer datas
        normalDataOut = material.normal;
        albedoDataOut = material.albedo.rgb;
        materialDataOut = vec3(material.metallic, material.smoothness, 0.5);
    }
#endif