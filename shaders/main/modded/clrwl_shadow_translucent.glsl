/*
================================ /// Super Duper Vanilla v1.3.9.h2 /// ================================

    Developed by Eldeston, presented by FlameRender (C) Studios.

    Copyright (C) 2025 Eldeston | FlameRender (C) Studios License


    By downloading this content you have agreed to the license and its terms of use.

================================ /// Super Duper Vanilla v1.3.9.h2 /// ================================
*/

/// Colorwheel translucent shadow program

/// -------------------------------- /// Vertex Shader /// -------------------------------- ///

#ifdef VERTEX
    #if WORLD_LIGHT == 1 && defined SHADOW_MAPPING
        out vec2 texCoord;

        #ifdef WORLD_CURVATURE
            uniform mat4 shadowModelViewInverse;
            uniform mat4 shadowModelView;
        #endif

        #include "/lib/lighting/shdDistort.glsl"

        void main(){
            // Get the Colorwheel diffuse texture coordinates
            texCoord = (gl_TextureMatrix[0] * gl_MultiTexCoord0).xy;

            // Transform the vertex into shadow view space
            vec3 vertexShdViewPos = mat3(gl_ModelViewMatrix) * gl_Vertex.xyz + gl_ModelViewMatrix[3].xyz;

            #ifdef WORLD_CURVATURE
                // Apply the same world curvature used by the standard shadow programs
                vec3 vertexShdEyePlayerPos = mat3(shadowModelViewInverse) * vertexShdViewPos;
                vec2 feetPlayerPosXZ = vertexShdEyePlayerPos.xz + shadowModelViewInverse[3].xz;

                vertexShdEyePlayerPos.y -= dot(feetPlayerPosXZ, feetPlayerPosXZ) * worldCurvatureInv;
                vertexShdViewPos = mat3(shadowModelView) * vertexShdEyePlayerPos;
            #endif

            // Convert to shadow clip space
            gl_Position.xyz = getMatScale(mat3(gl_ProjectionMatrix)) * vertexShdViewPos;
            gl_Position.z += gl_ProjectionMatrix[3].z;
            gl_Position.w = 1.0;

            // Apply the pack's shadow distortion
            gl_Position.xyz = getShdClipDistort(gl_Position.xyz);
        }
    #else
        void main(){
            gl_Position = vec4(-10);
        }
    #endif
#endif

/// -------------------------------- /// Fragment Shader /// -------------------------------- ///

#ifdef FRAGMENT
    #if WORLD_LIGHT == 1 && defined SHADOW_MAPPING
        /* RENDERTARGETS: 0 */
        layout(location = 0) out vec4 shadowColOut; // shadowcolor0

        in vec2 texCoord;

        uniform sampler2D gtexture;

        void main(){
            vec4 clrwlAlbedo = textureLod(gtexture, texCoord, 0);

            vec2 clrwlLightMap;
            vec4 clrwlOverlayColor;

            float clrwlAO;

            // Execute the Flywheel material, light, and cutout shaders
            clrwl_computeFragment(clrwlAlbedo, clrwlAlbedo, clrwlLightMap, clrwlAO, clrwlOverlayColor);

            // Alpha test, discard and return immediately
            if(clrwlAlbedo.a < ALPHA_THRESHOLD){ discard; return; }

            #ifdef SHADOW_COLOR
                // If the object is fully opaque, set to black. This fixes "color leaking" filtered shadows
                if(clrwlAlbedo.a == 1){
                    shadowColOut = vec4(0, 0, 0, 1);
                    return;
                }

                clrwlAlbedo.rgb = mix(clrwlAlbedo.rgb, clrwlOverlayColor.rgb, clrwlOverlayColor.a);

                // shadowcolor0 stores the shadow color; alpha is unused
                shadowColOut = vec4(clrwlAlbedo.rgb, 1);
            #else
                shadowColOut = vec4(0, 0, 0, 1);
            #endif
        }
    #else
        void main(){
            discard; return;
        }
    #endif
#endif