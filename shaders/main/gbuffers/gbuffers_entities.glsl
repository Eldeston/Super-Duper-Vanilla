/*
================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================

    Developed by Eldeston, presented by FlameRender (C) Studios.

    Copyright (C) 2025 Eldeston | FlameRender (C) Studios License


    By downloading this content you have agreed to the license and its terms of use.

================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================
*/

/// Buffer features: TAA jittering, complex shading, PBR, lightning, and world curvature

/// -------------------------------- /// Vertex Shader /// -------------------------------- ///

#ifdef VERTEX
    flat out float vertexAlpha;

    flat out vec2 vertexLightMap;

    flat out vec3 vertexColor;

    flat out mat3 TBN;

    out vec2 texCoord;

    out vec3 vertexFeetPlayerPos;

    #ifdef PARALLAX_OCCLUSION
        flat out vec2 vTexCoordScale;
        flat out vec2 vTexCoordPos;

        out vec2 vTexCoord;
    #endif

    uniform mat4 gbufferModelViewInverse;

    attribute vec4 at_tangent;

    #ifdef PARALLAX_OCCLUSION
        attribute vec2 mc_midTexCoord;
    #endif

    void main(){
        // Get vertex alpha
        vertexAlpha = gl_Color.a;
        // Get vertex color
        vertexColor = gl_Color.rgb;
        // Get buffer texture coordinates
        texCoord = (gl_TextureMatrix[0] * gl_MultiTexCoord0).xy;

        // Lightmap fix for mods
        #if WORLD_SKYLIGHT == 1
            vertexLightMap = lightMapCoord(gl_MultiTexCoord1.xy);
        #else
            vertexLightMap = vec2(lightMapCoord(gl_MultiTexCoord1.x), WORLD_SKYLIGHT_I);
        #endif

        // Get vertex tangent
        vec3 vertexNormal = fastNormalize(gl_Normal);
        // Get vertex tangent
        vec3 vertexTangent = fastNormalize(at_tangent.xyz);

        // Get vertex view position
        vec3 vertexViewPos = mat3(gl_ModelViewMatrix) * gl_Vertex.xyz + gl_ModelViewMatrix[3].xyz;
        // Get vertex eye player position
        vec3 vertexEyePlayerPos = mat3(gbufferModelViewInverse) * vertexViewPos;

        // Calculate TBN matrix
        TBN = mat3(gbufferModelViewInverse) * (gl_NormalMatrix * mat3(vertexTangent, cross(vertexTangent, vertexNormal) * sign(at_tangent.w), vertexNormal));

        #ifdef PARALLAX_OCCLUSION
            vec2 midCoord = (gl_TextureMatrix[0] * vec4(mc_midTexCoord, 0, 0)).xy;
            vec2 texMinMidCoord = texCoord - midCoord;

            vTexCoordScale = abs(texMinMidCoord) * 2.0;
            vTexCoordPos = min(texCoord, midCoord - texMinMidCoord);

            vTexCoord = sign(texMinMidCoord) * 0.5 + 0.5;
        #endif

        #ifdef WORLD_CURVATURE
            // Get vertex feet player position
            vec2 vertexFeetPlayerPosXZ = vertexEyePlayerPos.xz + gbufferModelViewInverse[3].xz;

            // Apply curvature distortion
            vertexEyePlayerPos.y -= lengthSquared(vertexFeetPlayerPosXZ) * worldCurvatureInv;

            // Convert back to vertex view position
            vertexViewPos = vertexEyePlayerPos * mat3(gbufferModelViewInverse);

            // Output vertex feet player position
            vertexFeetPlayerPos = vec3(vertexFeetPlayerPosXZ.x, vertexEyePlayerPos.y + gbufferModelViewInverse[3].y, vertexFeetPlayerPosXZ.y);
        #else
            // Get vertex feet player position
            vertexFeetPlayerPos = vertexEyePlayerPos + gbufferModelViewInverse[3].xyz;
        #endif

        // Convert to clip position and output as final position
        // gl_Position = gl_ProjectionMatrix * vertexViewPos;
        gl_Position.xyz = getMatScale(mat3(gl_ProjectionMatrix)) * vertexViewPos;
        gl_Position.z += gl_ProjectionMatrix[3].z;

        gl_Position.w = -vertexViewPos.z;
    }
#endif

/// -------------------------------- /// Fragment Shader /// -------------------------------- ///

#ifdef FRAGMENT
    /* RENDERTARGETS: 0,1,2,3 */
    layout(location = 0) out vec4 sceneColOut; // colortex0
    layout(location = 1) out vec3 normalDataOut; // colortex1
    layout(location = 2) out vec3 albedoDataOut; // colortex2
    layout(location = 3) out vec3 materialDataOut; // colortex3

    flat in float vertexAlpha;

    flat in vec2 vertexLightMap;

    flat in vec3 vertexColor;

    flat in mat3 TBN;

    in vec2 texCoord;

    in vec3 vertexFeetPlayerPos;

    #ifdef PARALLAX_OCCLUSION
        flat in vec2 vTexCoordScale;
        flat in vec2 vTexCoordPos;

        in vec2 vTexCoord;
    #endif

    uniform int entityId;

    uniform float nightVision;
    uniform float lightningFlash;

    uniform vec4 entityColor;

    uniform sampler2D gtexture;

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

    #if PBR_MODE <= 2
        #include "/lib/PBR/integratedPBR.glsl"
    #else
        #include "/lib/PBR/labPBR.glsl"
    #endif

    #include "/lib/dimension/skyAdapter.glsl"

    #include "/lib/lighting/subsurfaceScattering.glsl"
    #include "/lib/lighting/complexShadingForward.glsl"

    void main(){
        // Declare materials
        dataPBR material;
        getPBR(material, entityId);
        
        // Alpha test, discard and return immediately
        if(material.albedo.a < ALPHA_THRESHOLD) return;

        // Nametag
        if(vertexAlpha >= 0.24 && vertexAlpha < 0.255) material.albedo.a *= vertexAlpha;

        // Apply entity color tint
        material.albedo.rgb = mix(material.albedo.rgb, entityColor.rgb, entityColor.a);

        // Convert to linear space
        material.albedo.rgb = toLinear(material.albedo.rgb);

        // Write to HDR scene color
        sceneColOut = complexShadingForward(material, vertexLightMap, vertexFeetPlayerPos);

        #ifdef IRIS_INLINE_GLINT
            if(mc_hasGlint()){
                vec3 glint = toLinear(mc_sampleGlint());
                sceneColOut.rgb += glint * glint * EMISSIVE_INTENSITY; // this is the specific blending glint uses
            }
        #endif

        // Write buffer datas
        normalDataOut = material.normal;
        albedoDataOut = material.albedo.rgb;
        materialDataOut = vec3(material.metallic, material.smoothness, 0.5);
    }
#endif