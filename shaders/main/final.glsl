/*
================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================

    Developed by Eldeston, presented by FlameRender (C) Studios.

    Copyright (C) 2025 Eldeston | FlameRender (C) Studios License


    By downloading this content you have agreed to the license and its terms of use.

================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================
*/

/// Buffer features: Buffer settings, retro filter, chromatic aberration, and sharpen filter

/// -------------------------------- /// Vertex Shader /// -------------------------------- ///

#ifdef VERTEX
    noperspective out vec2 texCoord;

    void main(){
        // Get buffer texture coordinates
        texCoord = gl_MultiTexCoord0.xy;

        gl_Position = vec4(gl_Vertex.xy * 2.0 - 1.0, 0, 1);
    }
#endif

/// -------------------------------- /// Fragment Shader /// -------------------------------- ///

#ifdef FRAGMENT
    // Final scene color out
    layout(location = 0) out vec3 finalColOut;

    noperspective in vec2 texCoord;

    /*
    Buffer settings, the compiler will attempt to read the commented lines:

    const int shadowcolor0Format = RGB8;

    const int colortex0Format = R11F_G11F_B10F;
    const int colortex1Format = RGB16_SNORM;
    const int colortex2Format = RGBA8;
    const int colortex3Format = RGB8;
    const int colortex4Format = R11F_G11F_B10F;
    const int colortex5Format = R11F_G11F_B10F;
    const int colortex6Format = RGB8;
    const int colortex7Format = R16F;
    */

    // NOTE: Do not disable main HDR, normal, and material-mask clears
    // May produce visual artifacts

    // Sky silhoutte fix
    const bool colortex0Clear = true;
    const vec4 colortex0ClearColor = vec4(0, 0, 0, 1);
    // SSAO without normals fix for beacon
    const bool colortex1Clear = true;
    const vec4 colortex1ClearColor = vec4(0, 0, 0, 1);
    // Shading mask clear (colortex3.b = 0 for sky/deferred)
    const bool colortex3Clear = true;
    const vec4 colortex3ClearColor = vec4(0, 0, 0, 1);

    // Disable to save performance
    const bool shadowcolor0Clear = false;
    const bool colortex2Clear = false;

    // Needed for temporal filtering
    const bool colortex4Clear = false;
    const bool colortex5Clear = false;
    const bool colortex6Clear = false;
    const bool colortex7Clear = false;

    // Explicit pack defaults (avoid relying on loader defaults)
    const float ambientOcclusionLevel = 1.0;
    const float wetnessHalflife = 600.0;
    const float eyeBrightnessHalflife = 10.0;
    const float centerDepthHalflife = 1.0;

    // Deliberately throw an error when the mod is unavailable for debug
    #if (BUFFER_VIEW == -5 || BUFFER_VIEW == -6) && !defined DISTANT_HORIZONS
        #error "This buffer view needs Distant Horizons. Pick another Buffer view."
    #endif

    // Buffer debugging when changing buffer views
    #if BUFFER_VIEW >= 0
        #define BUFFER_SET MACRO_CONCAT(colortex, BUFFER_VIEW)
    #elif BUFFER_VIEW == -1
        #define BUFFER_SET depthtex0
    #elif BUFFER_VIEW == -2
        #define BUFFER_SET depthtex1
    #elif BUFFER_VIEW == -3
        #define BUFFER_SET depthtex2
    #elif BUFFER_VIEW == -4
        #define BUFFER_SET shadowcolor0
    #elif BUFFER_VIEW == -5
        #define BUFFER_SET dhDepthTex0
    #elif BUFFER_VIEW == -6
        #define BUFFER_SET dhDepthTex1
    #endif

    // WOHOOOO FINAL BUFFER
    uniform sampler2D BUFFER_SET;

    #if (ANTI_ALIASING != 0 && defined SHARPEN_FILTER) || defined CHROMATIC_ABERRATION
        uniform float pixelWidth;
        uniform float pixelHeight;
    #endif

    #ifdef RETRO_FILTER
        uniform float viewWidth;
        uniform float viewHeight;
    #endif

    #if ANTI_ALIASING != 0 && defined SHARPEN_FILTER
        // https://www.shadertoy.com/view/lslGRr
        vec3 sharpenFilter(in vec3 color, in vec2 uv, in vec2 pixelSize){
            vec2 topRightCorner = uv + pixelSize;
            vec2 bottomLeftCorner = uv - pixelSize;

            vec3 blur = textureLod(BUFFER_SET, bottomLeftCorner, 0).rgb + textureLod(BUFFER_SET, topRightCorner, 0).rgb +
                textureLod(BUFFER_SET, vec2(bottomLeftCorner.x, topRightCorner.y), 0).rgb + textureLod(BUFFER_SET, vec2(topRightCorner.x, bottomLeftCorner.y), 0).rgb;
            
            return color * 2.0 - blur * 0.25;
        }
    #endif

    void main(){
        #if defined CHROMATIC_ABERRATION || (ANTI_ALIASING != 0 && defined SHARPEN_FILTER)
            vec2 pixelSize = vec2(pixelWidth, pixelHeight);
        #endif

        #ifdef RETRO_FILTER
            const float texCoordScale = 0.5 / MC_RENDER_QUALITY;
            vec2 retroResolution = vec2(viewWidth, viewHeight) * texCoordScale;
            vec2 retroCoord = floor(texCoord * retroResolution) / retroResolution;

            #define texCoord retroCoord
        #endif

        #ifdef CHROMATIC_ABERRATION
            vec2 chromaStrength = ((texCoord - 0.5) * ABERRATION_PIXEL_SIZE) * pixelSize;

            finalColOut = vec3(
                textureLod(BUFFER_SET, texCoord - chromaStrength, 0).r,
                textureLod(BUFFER_SET, texCoord, 0).g,
                textureLod(BUFFER_SET, texCoord + chromaStrength, 0).b
            );
        #else
            finalColOut = textureLod(BUFFER_SET, texCoord, 0).rgb;
        #endif

        #if ANTI_ALIASING != 0 && defined SHARPEN_FILTER
            finalColOut = sharpenFilter(finalColOut, texCoord, pixelSize);
        #endif
    }
#endif