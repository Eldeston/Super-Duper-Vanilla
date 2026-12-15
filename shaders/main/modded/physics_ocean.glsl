/*
================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================

    Developed by Eldeston, presented by FlameRender (C) Studios.

    Copyright (C) 2025 Eldeston | FlameRender (C) Studios License


    By downloading this content you have agreed to the license and its terms of use.

================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================
*/

/// Buffer features: TAA jittering, complex shading, animation, water noise, PBR, and world curvature

/// -------------------------------- /// Vertex Shader /// -------------------------------- ///

#ifdef VERTEX
    // Physics Mod varyings
    out float physics_localWaviness;

    out vec2 physics_localPosition;

    out vec2 vertexLightMap;
    out vec2 texCoord;

    out vec3 vertexColor;

    out vec3 vertexFeetPlayerPos;
    out vec3 vertexNormal;

    #ifdef WATER_NOISE
        out vec2 waterNoiseUv;
    #endif

    uniform mat4 gbufferModelViewInverse;
    
    #if ANTI_ALIASING == 2
        uniform int frameMod;

        uniform float pixelWidth;
        uniform float pixelHeight;

        #include "/lib/utility/taaJitter.glsl"
    #endif

    #ifdef WATER_ANIMATION
        uniform float vertexFrameTime;

        #include "/lib/vertex/waveWater.glsl"
    #endif

    #if defined WATER_NOISE || defined WATER_ANIMATION
        uniform vec3 cameraPosition;
    #endif

    #include "/lib/modded/physicsMod/physicsModVertex.glsl"

    void main(){
        // Get buffer texture coordinates
        texCoord = (gl_TextureMatrix[0] * gl_MultiTexCoord0).xy;
        // Get vertex color
        vertexColor = gl_Color.rgb;

        // Lightmap fix for mods
        #if WORLD_SKYLIGHT == 1
            vertexLightMap = lightMapCoord(gl_MultiTexCoord1.xy);
        #else
            vertexLightMap = vec2(lightMapCoord(gl_MultiTexCoord1.x), WORLD_SKYLIGHT_I);
        #endif

        // Get vertex normal
        vertexNormal = fastNormalize(gl_Normal);

        // Get vertex view position
        vec3 vertexViewPos = mat3(gl_ModelViewMatrix) * gl_Vertex.xyz + gl_ModelViewMatrix[3].xyz;
        // Get vertex eye player position
        vec3 vertexEyePlayerPos = mat3(gbufferModelViewInverse) * vertexViewPos;
        // Get vertex feet player position
        vec2 vertexFeetPlayerPosXZ = vertexEyePlayerPos.xz + gbufferModelViewInverse[3].xz;

        #if defined WATER_NOISE || defined WATER_ANIMATION
            // Get world position
            vec2 vertexWorldPosXZ = vertexFeetPlayerPosXZ + cameraPosition.xz;
        #endif

        #ifdef WATER_NOISE
            // Get water noise uv position
            waterNoiseUv = vertexWorldPosXZ * waterTileSizeInv;
        #endif

        // Physics mod vertex displacement
        // basic texture to determine how shallow/far away from the shore the water is
        physics_localWaviness = texelFetch(physics_waviness, ivec2(gl_Vertex.xz) - physics_textureOffset, 0).r;

        // pass this to the fragment shader to fetch the texture there for per fragment normals
        physics_localPosition = (gl_Vertex.xz - physics_waveOffset) * PHYSICS_XZ_SCALE * physics_oceanWaveHorizontalScale;

        // transform gl_Vertex (since it is the raw mesh, i.e. not transformed yet)
        vertexEyePlayerPos.y += physics_waveHeight(physics_localPosition, physics_localWaviness);

        #ifdef WATER_ANIMATION
            vertexEyePlayerPos = getWaterWave(vertexEyePlayerPos, vertexWorldPosXZ, 11102, vertexFrameTime);
        #endif

        #ifdef WORLD_CURVATURE
            // Apply curvature distortion
            vertexEyePlayerPos.y -= lengthSquared(vertexFeetPlayerPosXZ) * worldCurvatureInv;
        #endif

        // Convert back to vertex view position
        vertexViewPos = vertexEyePlayerPos * mat3(gbufferModelViewInverse);
        // Output vertex feet player position
        vertexFeetPlayerPos = vec3(vertexFeetPlayerPosXZ.x, vertexEyePlayerPos.y + gbufferModelViewInverse[3].y, vertexFeetPlayerPosXZ.y);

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

    // Physics Mod varyings
    in float physics_localWaviness;

    in vec2 physics_localPosition;

    in vec2 vertexLightMap;
    in vec2 texCoord;

    in vec3 vertexColor;

    in vec3 vertexFeetPlayerPos;
    in vec3 vertexNormal;

    #ifdef WATER_NOISE
        in vec2 waterNoiseUv;
    #endif

    uniform float nightVision;
    uniform float lightningFlash;

    uniform sampler2D gtexture;

    #ifdef WATER_STYLIZE_ABSORPTION
        uniform int isEyeInWater;
    #endif

    #if defined WATER_STYLIZE_ABSORPTION || defined WATER_FOAM
        uniform float far;
        uniform float near;

        uniform sampler2D depthtex1;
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

        #ifdef SHADOW_MAPPING
            uniform mat4 shadowProjection;

            #ifdef SHADOW_FILTER
                #if ANTI_ALIASING >= 2
                    uniform int frameCounter;
                #endif

                #include "/lib/utility/noiseFunctions.glsl"
            #endif

            #include "/lib/lighting/shdDistort.glsl"
            #include "/lib/lighting/shdSample.glsl"
        #endif

        #include "/lib/lighting/GGX.glsl"
        #include "/lib/dimension/lightAdapter.glsl"
    #endif

    #include "/lib/PBR/dataStructs.glsl"

    #ifdef WATER_NOISE
        uniform float fragmentFrameTime;

        #include "/lib/utility/noiseSample.glsl"
        #include "/lib/surface/water.glsl"
    #endif

    #include "/lib/dimension/skyAdapter.glsl"

    #include "/lib/lighting/subsurfaceScattering.glsl"
    #include "/lib/lighting/complexShadingForward.glsl"

    #include "/lib/modded/physicsMod/physicsModFragment.glsl"

    void main(){
        // Declare materials
        dataPBR material;
        material.normal = vertexNormal;
        material.albedo = textureGrad(gtexture, texCoord, dFdx(texCoord), dFdy(texCoord));

        // Alpha test, discard and return immediately
        if(material.albedo.a < ALPHA_THRESHOLD){ discard; return; }

        #if COLOR_MODE == 0
            material.albedo.rgb *= vertexColor;
        #elif COLOR_MODE == 1
            material.albedo.rgb = vec3(1);
        #elif COLOR_MODE == 2
            material.albedo.rgb = vec3(0);
        #elif COLOR_MODE == 3
            material.albedo.rgb = vertexColor;
        #endif

        material.smoothness = 0.96; material.emissive = 0.0;
        material.metallic = 0.04; material.porosity = 0.0;
        material.ss = 0.0; material.parallaxShd = 1.0;
        material.ambient = 1.0;

        float waterNoise = WATER_BRIGHTNESS;

        // Physics mod water normal calculation
        WavePixelData wave = physics_wavePixel(physics_localPosition, physics_localWaviness);

        // Underwater normal fix
        material.normal = wave.normal;

        // Apply physics foam
        float physicsFoam = fastSqrt(wave.foam);
        material.albedo = min(vec4(1), material.albedo + physicsFoam);

        #ifdef WATER_NOISE
            waterNoise *= (getCellNoise(waterNoiseUv) + physicsFoam) * 0.5;
        #endif

        #if defined WATER_STYLIZE_ABSORPTION || defined WATER_FOAM
            // Water color and foam. Fast depth linearization by DrDesten
            // Not great, but plausible for most scenarios
            float blockDelta = near / (1.0 - gl_FragCoord.z) - near / (1.0 - getDepth(depthtex1, ivec2(gl_FragCoord.xy), 0));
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

        // This is to make the water texture more prominent and part of the foam
        material.albedo += cubed(sumOf(material.albedo.rgb)) * 0.1;

        #ifdef WATER_FOAM
            // Probably needs more work
            material.albedo = min(vec4(1), material.albedo + min(0.66666667, exp2(blockDepth * 8.0) * 0.66666667));
        #endif

        material.albedo.rgb = toLinear(material.albedo.rgb);

        // Write to HDR scene color
        sceneColOut = complexShadingForward(material, vertexLightMap, vertexFeetPlayerPos);

        // Write buffer datas
        normalDataOut = material.normal;
        albedoDataOut = material.albedo.rgb;
        materialDataOut = vec3(material.metallic, material.smoothness, 0.5);
    }
#endif