/*
================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================

    Developed by Eldeston, presented by FlameRender (C) Studios.

    Copyright (C) 2025 Eldeston | FlameRender (C) Studios License


    By downloading this content you have agreed to the license and its terms of use.

================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================
*/

/// Buffer features: Combining bloom mips and lens flare

/// -------------------------------- /// Vertex Shader /// -------------------------------- ///

#ifdef VERTEX
    #if defined LENS_FLARE && WORLD_LIGHT == 1
        flat out vec3 sRGBLightCol;
        flat out vec4 shdLightDirScreenSpace;
    #endif

    #if defined LENS_FLARE && WORLD_LIGHT == 1 || defined BLOOM
        noperspective out vec2 texCoord;
    #endif

    #if defined LENS_FLARE && WORLD_LIGHT == 1
        uniform float blindness;
        uniform float darknessFactor;

        uniform mat4 gbufferProjection;
        uniform mat4 gbufferModelView;
        uniform mat4 shadowModelView;

        uniform sampler2D depthtex0;

        #if WORLD_WEATHER == 1
            uniform float rainStrength;
        #endif

        #if defined DISTANT_HORIZONS
            uniform sampler2D dhDepthTex0;
        #elif defined VOXY
            uniform sampler2D vxDepthTexOpaque;
        #endif

        #if WORLD_DAYCYCLE == 1
            uniform float dayCycle;
            uniform float twilightPhase;

        #endif

        #include "/lib/utility/depthTex.glsl"
        #include "/lib/utility/projectionFunctions.glsl"
        
        #include "/lib/dimension/lightAdapter.glsl"
    #endif


    void main(){
        #if defined LENS_FLARE && WORLD_LIGHT == 1 || defined BLOOM
            // Get buffer texture coordinates
            texCoord = gl_MultiTexCoord0.xy;
        #endif

        #if defined LENS_FLARE && WORLD_LIGHT == 1
            // Get shadow light view direction in screen space
            shdLightDirScreenSpace.xy = getScreenCoord(gbufferProjection, mat3(gbufferModelView) * vec3(shadowModelView[0].z, shadowModelView[1].z, shadowModelView[2].z));
            shdLightDirScreenSpace.zw = vec2(gbufferProjection[1].y * 0.72794047, getDepthTex(shdLightDirScreenSpace.xy) == 1);

            // Calculate lensflare visibility
            shdLightDirScreenSpace.w *= (1.0 - blindness) * (1.0 - darknessFactor) * LENS_FLARE_STRENGTH;

            #if WORLD_WEATHER == 1
                shdLightDirScreenSpace.w *= 1.0 - rainStrength;
            #endif

            // Get sRGB light halfPostColOut
            sRGBLightCol = toSRGB(worldLightColor()) * shdLightDirScreenSpace.w;
        #endif

        gl_Position = vec4(gl_Vertex.xy * 2.0 - 1.0, 0, 1);
    }
#endif

/// -------------------------------- /// Fragment Shader /// -------------------------------- ///

#ifdef FRAGMENT
    /* RENDERTARGETS: 4 */
    layout(location = 0) out vec3 halfPostColOut; // colortex4

    #if defined LENS_FLARE && WORLD_LIGHT == 1
        flat in vec3 sRGBLightCol;
        flat in vec4 shdLightDirScreenSpace;
    #endif

    #if defined LENS_FLARE && WORLD_LIGHT == 1 || defined BLOOM
        noperspective in vec2 texCoord;
    #endif

    #ifdef BLOOM
        uniform float halfPixelWidth;
        uniform float halfPixelHeight;

        uniform sampler2D colortex4;

        // vec3 getBloomTile(in vec2 coords, in float invScale){
        //     // Remap to bloom tile texture coordinates
        //     vec2 baseCoord = texCoord * invScale + coords;

        //     // Pixel size
        //     vec2 pixelSize = vec2(halfPixelWidth, halfPixelHeight);

        //     vec2 topRightCorner = baseCoord + pixelSize;
        //     vec2 bottomLeftCorner = baseCoord - pixelSize;

        //     // Apply box blur all tiles
        //     return (textureLod(colortex4, bottomLeftCorner, 0).rgb + textureLod(colortex4, topRightCorner, 0).rgb +
        //         textureLod(colortex4, vec2(bottomLeftCorner.x, topRightCorner.y), 0).rgb + textureLod(colortex4, vec2(topRightCorner.x, bottomLeftCorner.y), 0).rgb) * 0.25;
        // }

        // 9‑tap tent filter
        vec3 getBloomTile(in vec2 coords, in float invScale){
            // Remap to bloom tile texture coordinates
            vec2 baseCoord = texCoord * invScale + coords;

            // Bloom pixel size
            vec2 pixelOffSet = vec2(halfPixelWidth, halfPixelHeight);

            // Axial neighbors
            vec3 bloomCol0 = textureLod(colortex4, vec2(baseCoord.x + pixelOffSet.x, baseCoord.y), 0).rgb;
            bloomCol0 += textureLod(colortex4, vec2(baseCoord.x - pixelOffSet.x, baseCoord.y), 0).rgb;
            bloomCol0 += textureLod(colortex4, vec2(baseCoord.x, baseCoord.y + pixelOffSet.y), 0).rgb;
            bloomCol0 += textureLod(colortex4, vec2(baseCoord.x, baseCoord.y - pixelOffSet.y), 0).rgb;

            vec2 topRight = baseCoord + pixelOffSet * 0.5;
            vec2 bottomLeft = baseCoord - pixelOffSet * 0.5;

            // Diagonals
            vec3 bloomCol1 = textureLod(colortex4, topRight, 0).rgb;
            bloomCol1 += textureLod(colortex4, bottomLeft, 0).rgb;
            bloomCol1 += textureLod(colortex4, vec2(topRight.x, bottomLeft.y), 0).rgb;
            bloomCol1 += textureLod(colortex4, vec2(bottomLeft.x, topRight.y), 0).rgb;

            return (bloomCol0 + bloomCol1 * 2.0) * 0.08333333;
        }
    #endif

    #if defined LENS_FLARE && WORLD_LIGHT == 1
        uniform float aspectRatio;

        #include "/lib/post/lensFlare.glsl"
    #endif

    void main(){
        halfPostColOut = vec3(0);

        #ifdef BLOOM
            // Uncompress the HDR colors and upscale
            vec3 bloomCol = getBloomTile(vec2(0, 0), 0.5);
            bloomCol += getBloomTile(vec2(0, 0.5078125), 0.25);
            bloomCol += getBloomTile(vec2(0.2578125, 0.5078125), 0.125);
            bloomCol += getBloomTile(vec2(0.390625, 0.5078125), 0.0625);
            bloomCol += getBloomTile(vec2(0.4609375, 0.5078125), 0.03125);

            // Average the total samples (1 / 5 bloom tiles multiplied by 1 / 4 samples used for the box blur)
            bloomCol *= 0.2;

            // Apply bloom by tonemapped luma and BLOOM_STRENGTH
            halfPostColOut = bloomCol;
        #endif

        #if defined LENS_FLARE && WORLD_LIGHT == 1
            if(shdLightDirScreenSpace.w != 0) halfPostColOut += getLensFlare(texCoord - 0.5, shdLightDirScreenSpace.xy - 0.5);
        #endif
    }
#endif