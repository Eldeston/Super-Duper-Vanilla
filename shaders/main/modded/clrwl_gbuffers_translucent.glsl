/*
================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================

    Developed by Eldeston, presented by FlameRender (C) Studios.

    Copyright (C) 2025 Eldeston | FlameRender (C) Studios License


    By downloading this content you have agreed to the license and its terms of use.

================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================
*/

/// Buffer features: Colorwheel material processing, complex shading, PBR, and world curvature

/// Colorwheel translucent gbuffers program

/// -------------------------------- /// Vertex Shader /// -------------------------------- ///

#ifdef VERTEX
    flat out mat3 TBN;

    out vec2 texCoord;

    out vec3 vertexColor;
    out vec3 vertexFeetPlayerPos;

    uniform mat4 gbufferModelViewInverse;

    #if ANTI_ALIASING == 2
        uniform int frameMod;
        
        uniform float pixelWidth;
        uniform float pixelHeight;

        #include "/lib/utility/taaJitter.glsl"
    #endif

    attribute vec4 at_tangent;

    void main(){
        // Get the Colorwheel diffuse texture coordinates
        texCoord = (gl_TextureMatrix[0] * gl_MultiTexCoord0).xy;

        // Preserve the material vertex color for Colorwheel/PBR color modes
        vertexColor = gl_Color.rgb;

        vec3 vertexNormal = fastNormalize(gl_Normal);
        vec3 vertexTangent = fastNormalize(at_tangent.xyz);

        // Transform and output world/player view positions
        vec3 vertexViewPos = mat3(gl_ModelViewMatrix) * gl_Vertex.xyz + gl_ModelViewMatrix[3].xyz;
        vec3 vertexEyePlayerPos = mat3(gbufferModelViewInverse) * vertexViewPos;

        // Build the tangent-to-world matrix for normal/PBR calculations
        TBN = mat3(gbufferModelViewInverse) * (gl_NormalMatrix * mat3(vertexTangent, cross(vertexTangent, vertexNormal) * sign(at_tangent.w), vertexNormal));

        #ifdef WORLD_CURVATURE
            // Apply the pack's world curvature before projecting
            vec2 vertexFeetPlayerPosXZ = vertexEyePlayerPos.xz + gbufferModelViewInverse[3].xz;
            vertexEyePlayerPos.y -= lengthSquared(vertexFeetPlayerPosXZ) * worldCurvatureInv;
            vertexViewPos = vertexEyePlayerPos * mat3(gbufferModelViewInverse);
            vertexFeetPlayerPos = vec3(vertexFeetPlayerPosXZ.x, vertexEyePlayerPos.y + gbufferModelViewInverse[3].y, vertexFeetPlayerPosXZ.y);
        #else
            vertexFeetPlayerPos = vertexEyePlayerPos + gbufferModelViewInverse[3].xyz;
        #endif

        // Convert to clip space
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
    layout(location = 0) out vec4 sceneColOut;
    layout(location = 1) out vec4 normalDataOut;
    layout(location = 2) out vec4 albedoDataOut;
    layout(location = 3) out vec4 materialDataOut;

    flat in mat3 TBN;

    in vec2 texCoord;

    in vec3 vertexColor;
    in vec3 vertexFeetPlayerPos;

    uniform float nightVision;
    uniform float lightningFlash;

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

    vec4 clrwlColor;

    float clrwlAO;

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
        vec4 clrwlOverlayColor;
        vec4 clrwlAlbedo = textureLod(gtexture, texCoord, 0);
        vec2 clrwlLightMap;

        // Execute Flywheel material, light, and cutout shaders
        clrwl_computeFragment(clrwlAlbedo, clrwlColor, clrwlLightMap, clrwlAO, clrwlOverlayColor);
        clrwlColor.rgb = mix(clrwlColor.rgb, clrwlOverlayColor.rgb, clrwlOverlayColor.a);

        // Run the existing PBR and forward-shading pipeline
        dataPBR material;
        getPBR(material, 0);

        if(material.albedo.a < ALPHA_THRESHOLD) return;
        material.albedo.rgb = toLinear(material.albedo.rgb);

        sceneColOut = complexShadingForward(material, clrwlLightMap, vertexFeetPlayerPos);
        normalDataOut = vec4(material.normal, 1);
        albedoDataOut = vec4(material.albedo.rgb, 1);
        materialDataOut = vec4(material.metallic, material.smoothness, 0.5, 1);
    }
#endif