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