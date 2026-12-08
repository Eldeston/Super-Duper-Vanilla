/*
================================ /// Super Duper Vanilla v1.3.9.h2 /// ================================

    Developed by Eldeston, presented by FlameRender (C) Studios.

    Copyright (C) 2025 Eldeston | FlameRender (C) Studios License


    By downloading this content you have agreed to the license and its terms of use.

================================ /// Super Duper Vanilla v1.3.9.h2 /// ================================
*/

/// Buffer features: TAA jittering, direct shading, and world curvature

/// -------------------------------- /// Vertex Shader /// -------------------------------- ///

#ifdef VERTEX
    flat out vec4 vertexColor;

    out vec2 texCoord;

    uniform int renderStage;

    uniform mat4 gbufferModelViewInverse;

    #if ANTI_ALIASING == 2
        uniform int frameMod;

        uniform float pixelWidth;
        uniform float pixelHeight;

        #include "/lib/utility/taaJitter.glsl"
    #endif

    void main(){
        // Get buffer texture coordinates
        texCoord = (gl_TextureMatrix[0] * gl_MultiTexCoord0).xy;

        // Set vertex color for mod compatibility
        vertexColor = gl_Color;

        // Get vertex view position
        vec3 vertexViewPos = mat3(gl_ModelViewMatrix) * gl_Vertex.xyz + gl_ModelViewMatrix[3].xyz;

        // Get vertex eye player position
        vec3 vertexFeetPlayerPos = mat3(gbufferModelViewInverse) * vertexViewPos;

        // This is because world curvature isn't applied to the player hand
        if(renderStage == MC_RENDER_STAGE_HAND_SOLID || renderStage == MC_RENDER_STAGE_HAND_TRANSLUCENT){
            // Hand's is unique because of view bobbing
            vertexFeetPlayerPos -= gbufferModelViewInverse[3].xyz;
        }else{
            #ifdef WORLD_CURVATURE
                // Apply curvature distortion
                vertexFeetPlayerPos.y -= lengthSquared(vertexFeetPlayerPos.xz + gbufferModelViewInverse[3].xz) * worldCurvatureInv;
            #endif
        }
            
        // Convert back to vertex view position
        vertexViewPos = vertexFeetPlayerPos * mat3(gbufferModelViewInverse);

        // Convert to clip position and output as final position
        // gl_Position = gl_ProjectionMatrix * vertexViewPos;
        gl_Position.xyz = getMatScale(mat3(gl_ProjectionMatrix)) * vertexViewPos;
        gl_Position.z += gl_ProjectionMatrix[3].z;

        gl_Position.w = -vertexViewPos.z;

        #if ANTI_ALIASING == 2
            // This is because TAA jittering isn't applied to the player hand
            if(renderStage == MC_RENDER_STAGE_HAND_SOLID || renderStage == MC_RENDER_STAGE_HAND_TRANSLUCENT){
                gl_Position.xy += jitterPos(gl_Position.w);

            }
        #endif

        // Fixes z-fighting on spider eyes
        gl_Position.z *= 0.9999;
    }
#endif

/// -------------------------------- /// Fragment Shader /// -------------------------------- ///

#ifdef FRAGMENT
    /* RENDERTARGETS: 0 */
    layout(location = 0) out vec3 sceneColOut; // colortex0

    flat in vec4 vertexColor;

    in vec2 texCoord;

    // Get albedo texture
    uniform sampler2D gtexture;

    void main(){
        // Get albedo color
        vec4 albedo = textureLod(gtexture, texCoord, 0) * vertexColor;

        // Alpha test, discard and return immediately
        if(albedo.a < ALPHA_THRESHOLD){ discard; return; }

        // Convert to linear space
        albedo.rgb = toLinear(albedo.rgb);

        // Since the blend is set to add, simply base the glow from the avarage of the albedo's luminance squared
        // Then use vertexAlpha where it stores the vanilla emissive brightness
        float emissiveMap = maxOf(albedo.rgb) * albedo.a;
        sceneColOut = albedo.rgb * emissiveMap;
    }
#endif