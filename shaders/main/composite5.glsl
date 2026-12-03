/*
================================ /// Super Duper Vanilla v1.3.9.h2 /// ================================

    Developed by Eldeston, presented by FlameRender (C) Studios.

    Copyright (C) 2025 Eldeston | FlameRender (C) Studios License


    By downloading this content you have agreed to the license and its terms of use.

================================ /// Super Duper Vanilla v1.3.9.h2 /// ================================
*/

/// Buffer features: Fast Approximate Anti-Aliasing (FXAA)

/// -------------------------------- /// Vertex Shader /// -------------------------------- ///

#ifdef VERTEX
    #if ANTI_ALIASING == 1 || ANTI_ALIASING == 3
        noperspective out vec2 texCoord;
    #endif

    void main(){
        #if ANTI_ALIASING == 1 || ANTI_ALIASING == 3
            // Get buffer texture coordinates
            texCoord = gl_MultiTexCoord0.xy;
        #endif

        gl_Position = vec4(gl_Vertex.xy * 2.0 - 1.0, 0, 1);
    }
#endif

/// -------------------------------- /// Fragment Shader /// -------------------------------- ///

#ifdef FRAGMENT
    /* RENDERTARGETS: 0 */
    layout(location = 0) out vec3 sceneColOut; // colortex0

    // Needs to be enabled by force to be able to use LOD fully even with textureLod
    const bool colortex0MipmapEnabled = true;

    uniform sampler2D colortex0;

    #if ANTI_ALIASING == 1 || ANTI_ALIASING == 3
        noperspective in vec2 texCoord;

        uniform float pixelWidth;
        uniform float pixelHeight;

        #include "/lib/antialiasing/fxaa.glsl"
    #endif

    void main(){
        #if ANTI_ALIASING == 1 || ANTI_ALIASING == 3
            sceneColOut = textureFXAA(ivec2(gl_FragCoord.xy));
        #else
            sceneColOut = texelFetch(colortex0, ivec2(gl_FragCoord.xy), 0).rgb;
        #endif
    }
#endif