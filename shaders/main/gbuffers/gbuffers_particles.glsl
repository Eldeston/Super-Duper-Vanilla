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
    flat out vec2 vertexLightMap;

    flat out vec3 vertexColor;

    out vec2 texCoord;

    #if WORLD_LIGHT == 1 && defined SHADOW_MAPPING
        out vec3 vertexShdPos;
    #endif

    #if defined SHADOW_MAPPING && WORLD_LIGHT == 1 || defined WORLD_CURVATURE
        uniform mat4 gbufferModelViewInverse;
    #endif

    #if WORLD_LIGHT == 1 && defined SHADOW_MAPPING
        uniform mat4 shadowModelView;
        uniform mat4 shadowProjection;
    #endif

    #if ANTI_ALIASING == 2
        uniform int frameMod;

        uniform float pixelWidth;
        uniform float pixelHeight;

        #include "/lib/utility/taaJitter.glsl"
    #endif
    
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

        // Get vertex view position
        vec3 vertexViewPos = mat3(gl_ModelViewMatrix) * gl_Vertex.xyz + gl_ModelViewMatrix[3].xyz;

        #if defined SHADOW_MAPPING && WORLD_LIGHT == 1 || defined WORLD_CURVATURE
            // Get vertex eye player position
            vec3 vertexEyePlayerPos = mat3(gbufferModelViewInverse) * vertexViewPos;
        #endif

        #ifdef WORLD_CURVATURE
            // Get vertex feet player position
            vec2 vertexFeetPlayerPosXZ = vertexEyePlayerPos.xz + gbufferModelViewInverse[3].xz;

            // Apply curvature distortion
            vertexEyePlayerPos.y -= lengthSquared(vertexFeetPlayerPosXZ) * worldCurvatureInv;

            // Convert back to vertex view position
            vertexViewPos = vertexEyePlayerPos * mat3(gbufferModelViewInverse);
        #endif

        #if defined SHADOW_MAPPING && WORLD_LIGHT == 1
            // Calculate shadow pos in vertex
            vertexShdPos = vec3(shadowProjection[0].x, shadowProjection[1].y, shadowProjection[2].z) * (mat3(shadowModelView) * (vertexEyePlayerPos + gbufferModelViewInverse[3].xyz) + shadowModelView[3].xyz);
            vertexShdPos.z += shadowProjection[3].z;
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
    /* RENDERTARGETS: 0,3 */
    layout(location = 0) out vec4 sceneColOut; // colortex0
    layout(location = 1) out vec3 materialDataOut; // colortex3

    flat in vec2 vertexLightMap;

    flat in vec3 vertexColor;

    in vec2 texCoord;

    #if WORLD_LIGHT == 1 && defined SHADOW_MAPPING
        in vec3 vertexShdPos;
    #endif

    uniform float nightVision;
    uniform float lightningFlash;

    uniform ivec2 atlasSize;

    uniform sampler2D gtexture;

    #if WORLD_DAYCYCLE == 1
        uniform float dayCycle;
    #endif

    #if WORLD_VANILLAFOG == 1
        uniform vec3 fogColor;
    #endif

    #if WORLD_LIGHT == 1
        uniform float shdFade;

        #if WORLD_WEATHER == 1
            uniform float rainStrength;
        #endif

        #if WORLD_DAYCYCLE == 1
            uniform float twilightPhase;
        #endif

        #ifdef SHADOW_MAPPING
            uniform int isEyeInWater;

            #if WORLD_SKYLIGHT == 1
                uniform float eyeSkylight;
                
                float eyeBrightFact = eyeSkylight;
            #else
                const float eyeBrightFact = WORLD_SKYLIGHT_I;
            #endif

            #ifdef SHADOW_FILTER
                #if ANTI_ALIASING >= 2
                    uniform int frameCounter;
                #endif

                #include "/lib/utility/noiseFunctions.glsl"
            #endif

            #include "/lib/lighting/shdDistort.glsl"
            #include "/lib/lighting/shdSample.glsl"
        #endif

        #include "/lib/dimension/lightAdapter.glsl"
    #endif

    #include "/lib/dimension/skyAdapter.glsl"

    #include "/lib/lighting/basicShadingForward.glsl"

    void main(){
        // Get albedo
        vec4 albedo = textureLod(gtexture, texCoord, 0);

        // Alpha test, discard and return immediately
        if(albedo.a < ALPHA_THRESHOLD){ discard; return; }

        // Particle emissives
        if((vertexColor.r * 0.5 > vertexColor.g + vertexColor.b || (vertexColor.r + vertexColor.b > vertexColor.g * 2.0 && abs(vertexColor.r - vertexColor.b) < 0.2) || ((albedo.r + albedo.g + albedo.b > 1.6 || (vertexColor.r != vertexColor.g && vertexColor.g != vertexColor.b)) && vertexLightMap.x == 1)) && atlasSize.x <= 1024 && atlasSize.x > 0){
            sceneColOut = vec4(toLinear(albedo.rgb * vertexColor) * EMISSIVE_INTENSITY, albedo.a);
            return; // Return immediately, no need for lighting calculation
        }

        #if COLOR_MODE == 0
            albedo.rgb *= vertexColor;
        #elif COLOR_MODE == 1
            albedo.rgb = vec3(1);
        #elif COLOR_MODE == 2
            albedo.rgb = vec3(0);
        #elif COLOR_MODE == 3
            albedo.rgb = vertexColor;
        #endif

        // Convert to linear space
        albedo.rgb = toLinear(albedo.rgb);

        // Apply simple shading
        sceneColOut = vec4(basicShadingForward(albedo.rgb, vertexLightMap), albedo.a);

        // Write material data
        materialDataOut = vec3(0, 0, 0.5);
    }
#endif