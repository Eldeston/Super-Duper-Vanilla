#include "shdSampleVar.glsl"

// Shadow opaque
uniform sampler2DShadow shadowtex0;

#ifdef SHADOW_COLOR
    // Shadow color
    uniform sampler2D shadowcolor0;

    // Shadow w/o translucents
    uniform sampler2DShadow shadowtex1;
#endif

vec3 getShdCol(in vec3 shdPos){
    #ifdef SHADOW_COLOR
        // Sample shadows
        float shd0 = textureLod(shadowtex0, shdPos, 0);
        // If not in shadow, return "white"
        if(shd0 == 1) return vec3(1);
        // Sample opaque only shadows
        float shd1 = textureLod(shadowtex1, shdPos, 0);
        // If in shadow, return "black"
        if(shd1 == 0) return vec3(0);
        // Otherwise, calculate the full shadow color
        return texelFetch(shadowcolor0, ivec2(shdPos.xy * shadowMapResolution), 0).rgb * (1.0 - shd0) * shd1 + shd0;
    #else
        // Sample shadows and return directly
        return vec3(textureLod(shadowtex0, shdPos, 0));
    #endif
}

vec3 getShdCol(in vec3 shdPos, in float dither, in float offSetSize, in uint samples){
    float sampledAngle = dither;
    float samplesInv = 1.0 / samples;

    vec3 sampledFilter = vec3(0);

    for(uint i = 1u; i <= samples; i++){
        sampledAngle += GOLDEN_RATIO;
        float offSetFinal = sqrt(i * samplesInv) * offSetSize;

        vec2 randVec = vec2(cos(sampledAngle), sin(sampledAngle)) * offSetFinal;
        sampledFilter += getShdCol(vec3(shdPos.xy + randVec, shdPos.z));
    }

    return sampledFilter * samplesInv;
}

#ifdef SUBSURFACE_SCATTERING
    // Subsurface variants: color in RGB, visibility (opaque shadows only) in A
    vec4 getShdColVis(in vec3 shdPos){
        #ifdef SHADOW_COLOR
            // Sample shadows
            float shd0 = textureLod(shadowtex0, shdPos, 0);
            // If not in shadow, return "white"
            if(shd0 == 1) return vec4(1);
            // Sample opaque only shadows
            float shd1 = textureLod(shadowtex1, shdPos, 0);
            // If in shadow, return "black"
            if(shd1 == 0) return vec4(0);
            // Otherwise, calculate the full shadow color
            return vec4(texelFetch(shadowcolor0, ivec2(shdPos.xy * shadowMapResolution), 0).rgb * (1.0 - shd0) * shd1 + shd0, shd1);
        #else
            // Sample shadows and return directly
            return vec4(textureLod(shadowtex0, shdPos, 0));
        #endif
    }

    vec4 getShdColVis(in vec3 shdPos, in float dither, in float offSetSize, in uint samples){
        float sampledAngle = dither;
        float samplesInv = 1.0 / samples;

        vec4 sampledFilter = vec4(0);

        for(uint i = 1u; i <= samples; i++){
            sampledAngle += GOLDEN_RATIO;
            float offSetFinal = sqrt(i * samplesInv) * offSetSize;

            vec2 randVec = vec2(cos(sampledAngle), sin(sampledAngle)) * offSetFinal;
            sampledFilter += getShdColVis(vec3(shdPos.xy + randVec, shdPos.z));
        }

        return sampledFilter * samplesInv;
    }

    // Subsurface shadowing shared by shadow mapped and approximated lighting
    // shdColVis: light color * visibility in RGB, visibility in A
    vec3 getSubSurfaceShd(in vec3 albedo, in vec4 shdColVis){
        // Extinction coefficient based on albedo, floored to avoid dividing by zero
        vec3 albedoCoEff = (5.0 * maxOf(albedo)) / max(albedo, vec3(0.0001));
        // Tint is applied after the extinction so colored shadows keep their color
        vec3 shadowTint = min(shdColVis.rgb / (0.0001 + shdColVis.a), vec3(1));

        return max(vec3(0), exp2((shdColVis.a - 1.0) * albedoCoEff)) * shadowTint;
    }

    // Subsurface shadowing shared by shadow mapped and approximated lighting
    // shdColVis: light color * visibility in RGB, visibility in A
    vec3 getSubSurfaceShd(in vec3 albedo, in float shdColVis){
        // Extinction coefficient based on albedo, floored to avoid dividing by zero
        vec3 albedoCoEff = (5.0 * maxOf(albedo)) / max(albedo, vec3(0.0001));
        // Tint is applied after the extinction so colored shadows keep their color
        float shadowTint = min(shdColVis / (0.0001 + shdColVis), 1);

        return max(vec3(0), (exp2((shdColVis - 1.0) * albedoCoEff))) * shadowTint;
    }
#endif