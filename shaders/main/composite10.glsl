/*
================================ /// Super Duper Vanilla v1.3.9.h2 /// ================================

    Developed by Eldeston, presented by FlameRender (C) Studios.

    Copyright (C) 2025 Eldeston | FlameRender (C) Studios License


    By downloading this content you have agreed to the license and its terms of use.

================================ /// Super Duper Vanilla v1.3.9.h2 /// ================================
*/

/// Buffer features: Bloom blur 2nd gaussian pass

/// -------------------------------- /// Vertex Shader /// -------------------------------- ///

#ifdef VERTEX
    #ifdef BLOOM
        flat out float offSet0;
        flat out float offSet1;

        noperspective out vec2 texCoord;

        uniform float halfPixelHeight;
    #endif

    void main(){
        #ifdef BLOOM
            offSet0 = halfPixelHeight * 3.2307692308;
            offSet1 = halfPixelHeight * 1.3846153846;

            // Get buffer texture coordinates
            texCoord = gl_MultiTexCoord0.xy;
        #endif

        gl_Position = vec4(gl_Vertex.xy * 2.0 - 1.0, 0, 1);
    }
#endif

/// -------------------------------- /// Fragment Shader /// -------------------------------- ///

#ifdef FRAGMENT
    /* RENDERTARGETS: 4 */
    layout(location = 0) out vec3 bloomColOut; // colortex4

    #ifdef BLOOM
        flat in float offSet0;
        flat in float offSet1;

        noperspective in vec2 texCoord;

        // Needs to be enabled by force to be able to use LOD fully even with textureLod
        const bool colortex4MipmapEnabled = true;

        // uniform float halfPixelWidth;
        // uniform float halfPixelHeight;

        // No need to use mipmapping in this 2nd bloom pass, so we'll utilize texelFetch for some sweet, sweet performance
        uniform sampler2D colortex4;

        bool isBloomTile(in vec3 bloomCol, in vec2 bloomPos, in int scale, in int LOD){
            // Get bloom UV
            vec2 bloomUv = bloomPos * scale;

            // Apply padding
            return bloomUv.x < 0 || bloomUv.x > 1 || bloomUv.y < 0 || bloomUv.y > 1;
        }
    #endif

    void main(){
        #ifdef BLOOM
            // Skip empty spaces
            if(
                isBloomTile(vec3(0), texCoord, 2, 1) &&
                isBloomTile(bloomColOut, vec2(texCoord.x, texCoord.y - 0.5078125), 4, 2) &&
                isBloomTile(bloomColOut, vec2(texCoord.x - 0.2578125, texCoord.y - 0.5078125), 8, 3) &&
                isBloomTile(bloomColOut, vec2(texCoord.x - 0.390625, texCoord.y - 0.5078125), 16, 4) &&
                isBloomTile(bloomColOut, vec2(texCoord.x - 0.4609375, texCoord.y - 0.5078125), 32, 5)
            ){
                bloomColOut = vec3(0);
                return;
            }

            // Optimized 9x9 gaussian blur with only 5 texture fetches
            // Technique from https://www.rastergrid.com/blog/2010/09/efficient-gaussian-blur-with-linear-sampling/
            vec3 sample0 = textureLod(colortex4, vec2(texCoord.x, texCoord.y - offSet0), 0).rgb +
                textureLod(colortex4, vec2(texCoord.x, texCoord.y + offSet0), 0).rgb;
            vec3 sample1 = textureLod(colortex4, vec2(texCoord.x, texCoord.y - offSet1), 0).rgb +
                textureLod(colortex4, vec2(texCoord.x, texCoord.y + offSet1), 0).rgb;
            vec3 center = textureLod(colortex4, texCoord, 0).rgb;

            bloomColOut = sample0 * 0.0702702703 + sample1 * 0.3162162162 + center * 0.2270270270;

            // Find the initial offset for Kawase blur
            // vec2 pixelOffSet = vec2(halfPixelWidth, halfPixelHeight) * 1.5;

            // // Calculate offsets
            // vec2 topRight = texCoord + pixelOffSet;
            // vec2 bottomLeft = texCoord - pixelOffSet;

            // // Center
            // vec3 kawaseCol = textureLod(colortex4, texCoord, 0).rgb * 4.0;

            // // Diagonals
            // kawaseCol += textureLod(colortex4, topRight, 0).rgb;
            // kawaseCol += textureLod(colortex4, bottomLeft, 0).rgb;
            // kawaseCol += textureLod(colortex4, vec2(topRight.x, bottomLeft.y), 0).rgb;
            // kawaseCol += textureLod(colortex4, vec2(bottomLeft.x, topRight.y), 0).rgb;

            // bloomColOut = kawaseCol * 0.125;
        #else
            bloomColOut = vec3(0);
        #endif
    }
#endif