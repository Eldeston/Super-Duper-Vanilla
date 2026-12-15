/*
================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================

    Developed by Eldeston, presented by FlameRender (C) Studios.

    Copyright (C) 2025 Eldeston | FlameRender (C) Studios License


    By downloading this content you have agreed to the license and its terms of use.

================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================
*/

/// Buffer features: Lens flare, auto exposure, tonemapping, vignette and postColOut color grading

/// -------------------------------- /// Vertex Shader /// -------------------------------- ///

#ifdef VERTEX
    #ifdef AUTO_EXPOSURE
        flat out vec3 exposureTint;
    #endif

    #ifdef VIGNETTE
        noperspective out vec2 texCoord;
    #endif

    #ifdef AUTO_EXPOSURE
        uniform sampler2D colortex7;
    #endif

    void main(){
        #ifdef AUTO_EXPOSURE
            // Apply auto exposure by dividing it by the pixel's luminance in sRGB
            const float invMinimumExposure = 1.0 / MINIMUM_EXPOSURE;
            const vec3 baseExposureTint = vec3(TINT_R, TINT_G, TINT_B) * (EXPOSURE * 0.00392156863);
            exposureTint = baseExposureTint * min(inversesqrt(texelFetch(colortex7, ivec2(0), 0).r), invMinimumExposure);
        #endif

        #ifdef VIGNETTE
            texCoord = gl_MultiTexCoord0.xy;
        #endif

        gl_Position = vec4(gl_Vertex.xy * 2.0 - 1.0, 0, 1);
    }
#endif

/// -------------------------------- /// Fragment Shader /// -------------------------------- ///

#ifdef FRAGMENT
    /* RENDERTARGETS: 3 */
    layout(location = 0) out vec3 postColOut; // colortex3

    #ifdef AUTO_EXPOSURE
        flat in vec3 exposureTint;
    #endif

    #ifdef VIGNETTE
        noperspective in vec2 texCoord;
    #endif

    uniform sampler2D colortex0;

    #include "/lib/utility/noiseFunctions.glsl"

    #include "/lib/post/tonemap.glsl"

    void main(){
        // Screen texel coordinates
        ivec2 screenTexelCoord = ivec2(gl_FragCoord.xy);

        // Get scene color
        postColOut = texelFetch(colortex0, screenTexelCoord, 0).rgb;

        #ifdef VIGNETTE
            postColOut *= max(0.0, 1.0 - lengthSquared(texCoord - 0.5) * VIGNETTE_STRENGTH);
        #endif

        // Color tinting, exposure, and tonemapping
        #ifndef AUTO_EXPOSURE
            const vec3 exposureTint = vec3(TINT_R, TINT_G, TINT_B) * (EXPOSURE * 0.00392156863);
        #endif

        postColOut = modifiedReinhardJodieExtended(postColOut * exposureTint);

        // Gamma correction
        postColOut = toSRGB(postColOut);

        // Contrast and saturation
        postColOut = contrast(postColOut, CONTRAST);
        postColOut = saturation(postColOut, SATURATION);

        // Apply dithering to break postColOut banding
        postColOut += (IGN(gl_FragCoord.xy) - 0.5) * 0.00392156863;
    }
#endif