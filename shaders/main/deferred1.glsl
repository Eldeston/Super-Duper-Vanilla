/*
================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================

    Developed by Eldeston, presented by FlameRender (C) Studios.

    Copyright (C) 2025 Eldeston | FlameRender (C) Studios License


    By downloading this content you have agreed to the license and its terms of use.

================================ /// Super Duper Vanilla v1.3.9.h3 /// ================================
*/

/// Buffer features: Solid complex shading

/// -------------------------------- /// Vertex Shader /// -------------------------------- ///

#ifdef VERTEX
    flat out vec3 sRGBSkyCol;
    flat out vec3 skyCol;

    noperspective out vec2 texCoord;

    #if WORLD_LIGHT == 1
        flat out vec3 sRGBLightCol;
        flat out vec3 lightCol;

        #if WORLD_DAYCYCLE == 1
            flat out vec3 sRGBSunCol;
            flat out vec3 sunCol;
            flat out vec3 sRGBMoonCol;
            flat out vec3 moonCol;
        #endif

        #if CLOUD_TYPE != 0 && WORLD_CLOUDS == 1
            flat out vec3 cloudCol;
            flat out vec3 cloudStartPos;
        #endif
    #endif

    #if WORLD_DAYCYCLE == 1
        uniform float dayCycle;
    #endif

    #if WORLD_VANILLAFOG == 1
        uniform vec3 fogColor;
    #endif

    #if WORLD_LIGHT == 1
        #if WORLD_DAYCYCLE == 1
            uniform float twilightPhase;
        #endif

        #if CLOUD_TYPE != 0 && WORLD_CLOUDS == 1
            uniform float nightVision;
            uniform float lightningFlash;

            uniform float fragmentFrameTime;

            uniform vec3 cameraPosition;

            #if WORLD_DAYCYCLE == 1
                uniform float dayCycleAdjust;
            #endif
        #endif

        #include "/lib/dimension/lightAdapter.glsl"
    #endif

    #include "/lib/dimension/skyAdapter.glsl"

    void main(){
        // Get buffer texture coordinates
        texCoord = gl_MultiTexCoord0.xy;

        // Adapters return linear colors, sRGB copies are only for sRGB space sky rendering
        skyCol = worldSkyColor();
        sRGBSkyCol = toSRGB(skyCol);

        #if WORLD_LIGHT == 1
            lightCol = worldLightColor();
            sRGBLightCol = toSRGB(lightCol);

            #if WORLD_DAYCYCLE == 1
                sunCol = worldSunLight();
                sRGBSunCol = toSRGB(sunCol);
                moonCol = worldLightNight();
                sRGBMoonCol = toSRGB(moonCol);
            #endif

            #if CLOUD_TYPE != 0 && WORLD_CLOUDS == 1
                cloudCol = (toLinear(nightVision * 0.5 + AMBIENT_LIGHTING) + lightningFlash) + skyCol;

                #if WORLD_DAYCYCLE == 0
                    cloudCol += lightCol;
                #else
                    cloudCol += mix(moonCol, sunCol, dayCycleAdjust);
                #endif

                // Get the 1st layer of volumetric clouds position
                // Note that the clouds needs to move westward just as in vanilla
                cloudStartPos = vec3(cameraPosition.x + fragmentFrameTime, cameraPosition.y - cloudHeight, cameraPosition.z);
            #endif
        #endif

        gl_Position = vec4(gl_Vertex.xy * 2.0 - 1.0, 0, 1);
    }
#endif

/// -------------------------------- /// Fragment Shader /// -------------------------------- ///

#ifdef FRAGMENT
    /* RENDERTARGETS: 0 */
    layout(location = 0) out vec3 sceneColOut; // colortex0

    flat in vec3 sRGBSkyCol;
    flat in vec3 skyCol;

    #if WORLD_LIGHT == 1
        flat in vec3 sRGBLightCol;
        flat in vec3 lightCol;

        #if WORLD_DAYCYCLE == 1
            flat in vec3 sRGBSunCol;
            flat in vec3 sunCol;
            flat in vec3 sRGBMoonCol;
            flat in vec3 moonCol;
        #endif

        #if CLOUD_TYPE != 0 && WORLD_CLOUDS == 1
            flat in vec3 cloudCol;
            flat in vec3 cloudStartPos;
        #endif
    #endif

    noperspective in vec2 texCoord;

    uniform int isEyeInWater;

    uniform float borderFar;

    uniform float darkEffectFactor;

    uniform vec3 fogColor;

    uniform vec3 cameraPosition;

    uniform mat4 gbufferProjectionInverse;

    uniform mat4 gbufferModelViewInverse;

    // Main HDR buffer
    uniform sampler2D colortex0;
    uniform sampler2D colortex1;

    // For SSAO and material masks
    uniform sampler2D colortex2;
    uniform sampler2D colortex3;
    
    uniform sampler2D depthtex0;

    #if WORLD_AETHER == 1 || (CLOUD_TYPE != 0 && WORLD_CLOUDS == 1 && WORLD_LIGHT == 1 && defined DYNAMIC_CLOUDS) || (WORLD_LIGHT == 1 && WORLD_CELESTIAL == 2)
        uniform float fragmentFrameTime;
    #endif

    #if ANTI_ALIASING >= 2
        #if defined SSR || defined SSGI
            uniform int frameCounter;
        #endif

        #if defined ROUGH_REFLECTIONS || defined SSGI
            uniform float frameFract;
        #endif
    #endif

    #if WORLD_WEATHER == 1
        uniform float rainStrength;
    #endif

    #if WORLD_DAYCYCLE == 1
        uniform float dayCycle;

        #if WORLD_LIGHT == 1 && WORLD_CELESTIAL == 1
            uniform float dayCycleAdjust;
        #endif
    #endif

    #if WORLD_AETHER == 1 || WORLD_STARS == 1 || (WORLD_LIGHT == 1 && WORLD_CELESTIAL != 0)
        uniform mat4 shadowModelView;
    #endif

    #if defined DISTANT_HORIZONS
        uniform mat4 dhProjectionInverse;

        uniform sampler2D dhDepthTex0;
    #elif defined VOXY
        uniform mat4 vxProjInv;

        uniform sampler2D vxDepthTexOpaque;
    #endif

    #if WORLD_SKYLIGHT == 1
        uniform float eyeSkylight;
        
        float eyeBrightFact = eyeSkylight;
    #else
        const float eyeBrightFact = WORLD_SKYLIGHT_I;
    #endif

    #include "/lib/utility/projectionFunctions.glsl"

    #if defined SSR || defined SSGI
        uniform float viewWidth;
        uniform float viewHeight;

        uniform mat4 gbufferProjection;

        #include "/lib/utility/depthTex.glsl"
        #include "/lib/rayTracing/rayTracer.glsl"

        #ifdef PREVIOUS_FRAME
            uniform float pixelWidth;
            uniform float pixelHeight;

            uniform vec3 camPosDelta;

            uniform mat4 gbufferPreviousModelView;
            uniform mat4 gbufferPreviousProjection;

            uniform sampler2D colortex5;

            #include "/lib/utility/prevProjectionFunctions.glsl"
        #endif
    #endif

    #if WORLD_LIGHT == 1
        uniform float shdFade;

        #if CLOUD_TYPE != 0 && WORLD_CLOUDS == 1
            uniform float cloudDistantFar;

            uniform sampler2D colortex4;

            #include "/lib/rayTracing/voxelClouds.glsl"
        #endif
    #endif

    #ifdef SSAO
        float getSSAOBoxBlur(in ivec2 screenTexelCoord){
            ivec2 topRightCorner = screenTexelCoord + 1;
            ivec2 bottomLeftCorner = screenTexelCoord - 1;

            float sample0 = texelFetch(colortex2, topRightCorner, 0).a;
            float sample1 = texelFetch(colortex2, bottomLeftCorner, 0).a;
            float sample2 = texelFetch(colortex2, ivec2(topRightCorner.x, bottomLeftCorner.y), 0).a;
            float sample3 = texelFetch(colortex2, ivec2(bottomLeftCorner.x, topRightCorner.y), 0).a;

            return sample0 + sample1 + sample2 + sample3;
        }
    #endif

    #if OUTLINES != 0
        #if OUTLINES == 1
            uniform float near;
        #endif

        #include "/lib/post/outline.glsl"
    #endif

    #include "/lib/dimension/fogAdapter.glsl"
    #include "/lib/dimension/starAdapter.glsl"

    #if WORLD_AETHER == 1 || WORLD_STARS == 1 || (WORLD_LIGHT == 1 && WORLD_CELESTIAL == 2) || defined ROUGH_REFLECTIONS || defined SSGI
        #include "/lib/utility/noiseSample.glsl"
    #endif
    #include "/lib/utility/noiseFunctions.glsl"

    #include "/lib/atmospherics/skyRender.glsl"
    #include "/lib/atmospherics/fogRender.glsl"

    #include "/lib/lighting/complexShadingDeferred.glsl"

    void main(){
        bool realSky = false;
        // Screen texel coordinates
        ivec2 screenTexelCoord = ivec2(gl_FragCoord.xy);
        // Get screen space depth
        float depth = getDepth(depthtex0, screenTexelCoord, 0);

        // Distant Horizons and Voxy apparently uses a different depth texture
        #if defined DISTANT_HORIZONS
            realSky = depth == 1;
            if(realSky) depth = texelFetch(dhDepthTex0, screenTexelCoord, 0).x;
        #elif defined VOXY
            realSky = depth == 1;
            if(realSky) depth = texelFetch(vxDepthTexOpaque, screenTexelCoord, 0).x;
        #endif

        // Get screen pos
        vec3 screenPos = vec3(texCoord, depth);

        // Distant Horizons and Voxy apparently uses a different projection matrix
        #if defined DISTANT_HORIZONS
            vec3 viewPos = getViewPos(realSky ? dhProjectionInverse : gbufferProjectionInverse, screenPos);
        #elif defined VOXY
            vec3 viewPos = getViewPos(realSky ? vxProjInv : gbufferProjectionInverse, screenPos);
        #else
            vec3 viewPos = getViewPos(gbufferProjectionInverse, screenPos);
        #endif

        // Get eye player pos
        vec3 eyePlayerPos = mat3(gbufferModelViewInverse) * viewPos;
        // Get feet player pos
        vec3 feetPlayerPos = eyePlayerPos + gbufferModelViewInverse[3].xyz;

        // Get view distance
        float viewDot = lengthSquared(viewPos);
        float viewDotInvSqrt = inversesqrt(viewDot);

        // Get normalized eyePlayerPos
        vec3 nEyePlayerPos = eyePlayerPos * viewDotInvSqrt;

        // Get scene color
        sceneColOut = texelFetch(colortex0, screenTexelCoord, 0).rgb;

        #if WORLD_AETHER == 1 || WORLD_STARS == 1 || (WORLD_LIGHT == 1 && WORLD_CELESTIAL != 0)
            // Get sky pos by shadow model view
            vec3 skyPos = mat3(shadowModelView) * nEyePlayerPos;

            #if WORLD_LIGHT == 1 && WORLD_DAYCYCLE == 1
                // Flip if the sun has gone below the horizon
                if(dayCycle < 1) skyPos.xz = -skyPos.xz;
            #endif
        #else
            vec3 skyPos = vec3(0);
        #endif

        // Get basic sky simple color
        vec3 currSkyCol = getSkyBasic(nEyePlayerPos.y, skyPos.z);

        // If sky, do full sky render and return immediately
        if(screenPos.z == 1){
            // Calculate and output sky render
            sceneColOut = getFullSkyRender(nEyePlayerPos, skyPos, currSkyCol + sceneColOut) * exp2(-borderFar * darkEffectFactor);
            // Exit function immediately
            return;
        }

        // Declare and get materials
        vec2 matRaw0 = texelFetch(colortex3, screenTexelCoord, 0).xy;
        vec3 albedo = texelFetch(colortex2, screenTexelCoord, 0).rgb;
        vec3 normal = texelFetch(colortex1, screenTexelCoord, 0).xyz;

        // Apply deffered shading
        sceneColOut = complexShadingDeferred(sceneColOut, screenPos, viewPos, feetPlayerPos, normal * mat3(gbufferModelViewInverse), albedo, screenTexelCoord, viewDotInvSqrt, matRaw0.x, matRaw0.y, realSky);

        #if OUTLINES != 0
            // Outline calculation, rejecting materials with no normal and sky
            if((normal.x + normal.y + normal.z != 0) && !realSky) sceneColOut *= 1.0 + getOutline(screenTexelCoord, screenPos.z) * OUTLINE_BRIGHTNESS;
        #endif

        #ifdef SSAO
            // Apply ambient occlusion with simple blur
            sceneColOut *= getSSAOBoxBlur(screenTexelCoord);
        #endif

        float viewDist = viewDot * viewDotInvSqrt;

        // Get basic sky fog color
        vec3 fogSkyCol = getSkyFogRender(nEyePlayerPos, skyPos, currSkyCol);
        // Get fog factor
        float fogFactor = getFogFactor(viewDist, nEyePlayerPos.y, feetPlayerPos.y + cameraPosition.y);

        // Border fog
        #ifdef BORDER_FOG
            fogFactor = (fogFactor - 1.0) * getBorderFog(viewDist) + 1.0;
        #endif

        // Apply fog and darkness fog
        sceneColOut = ((fogSkyCol - sceneColOut) * fogFactor + sceneColOut) * exp2(-viewDist * darkEffectFactor);
    }
#endif