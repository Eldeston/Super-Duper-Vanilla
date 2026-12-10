/*
================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================

    Developed by Eldeston, presented by FlameRender (C) Studios.

    Copyright (C) 2025 Eldeston | FlameRender (C) Studios License


    By downloading this content you have agreed to the license and its terms of use.

================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================
*/

/// Buffer features: TAA jittering, and direct shading

/// -------------------------------- /// Vertex Shader /// -------------------------------- ///

#ifdef VERTEX
    #if WORLD_WEATHER == 0
        void main(){
            gl_Position = vec4(-10);
        }
    #else
        flat out float vertexLightMapX;

        out vec2 texCoord;

        #if ANTI_ALIASING == 2
            uniform int frameMod;

        uniform float pixelWidth;
        uniform float pixelHeight;

            #include "/lib/utility/taaJitter.glsl"
        #endif

        #ifdef WEATHER_ANIMATION
            uniform float rainStrength;

            uniform float vertexFrameTime;

            uniform vec3 cameraPosition;

            uniform mat4 gbufferModelViewInverse;

            #include "/lib/vertex/weatherWave.glsl"
        #endif

        void main(){
            // Lightmap fix for mods
            vertexLightMapX = lightMapCoord(gl_MultiTexCoord1.x);
            // Get buffer texture coordinates
            texCoord = (gl_TextureMatrix[0] * gl_MultiTexCoord0).xy;

            // Get vertex view position
            vec3 vertexViewPos = mat3(gl_ModelViewMatrix) * gl_Vertex.xyz + gl_ModelViewMatrix[3].xyz;

            #ifdef WEATHER_ANIMATION
                // Get vertex eye player position
                vec3 vertexEyePlayerPos = mat3(gbufferModelViewInverse) * vertexViewPos;

                // Get vertex feet player position
                vec2 vertexFeetPlayerPosXZ = vertexEyePlayerPos.xz + gbufferModelViewInverse[3].xz;
                // Get vertex world position
                vec2 vertexWorldPosXZ = vertexFeetPlayerPosXZ + cameraPosition.xz;

                // Apply weather wave animation
                if(rainStrength >= 0.005) vertexEyePlayerPos.xz = getWeatherWave(vertexEyePlayerPos, vertexWorldPosXZ);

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
#endif

/// -------------------------------- /// Fragment Shader /// -------------------------------- ///

#ifdef FRAGMENT
    #if WORLD_WEATHER == 0
        void main(){
            discard; return;
        }
    #else
        /* RENDERTARGETS: 0 */
        layout(location = 0) out vec4 sceneColOut; // colortex0

        flat in float vertexLightMapX;

        in vec2 texCoord;

        uniform float nightVision;
        uniform float lightningFlash;

        uniform sampler2D gtexture;

        #if WORLD_DAYCYCLE == 1
            uniform float dayCycle;
        #endif

        #if WORLD_VANILLAFOG == 1
            uniform vec3 fogColor;
        #endif

        #include "/lib/dimension/skyAdapter.glsl"
        
        void main(){
            // Get albedo color
            vec4 albedo = textureLod(gtexture, texCoord, 0);

            // Alpha test, discard and return immediately
            if(albedo.a < ALPHA_THRESHOLD){ discard; return; }

            // Convert to linear space
            albedo.rgb = toLinear(albedo.rgb);

            vec3 totalDiffuse = worldSkyColor() + toLinear(vertexLightMapX * blockLightColor) + toLinear(AMBIENT_LIGHTING + nightVision * 0.5);

            totalDiffuse += lightningFlash;

            sceneColOut = vec4(albedo.rgb * totalDiffuse, albedo.a);
        }
    #endif
#endif