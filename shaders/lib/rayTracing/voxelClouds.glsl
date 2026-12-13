// General cloud voxel size
const uint voxelSize = 16u;
const float voxelScale = 1.0 / voxelSize;

// My magnum opus, the ABSOLUTE Cinema, I present you...pure voxel traced DDA clouds.
vec2 voxelClouds(in vec3 nFeetPlayerPos, in vec3 camPos, in float sphereFar){
    // Create 2 analytical slabs
    float nFeetPlayerPosInvY = 1.0 / nFeetPlayerPos.y;
    float higherSlabDist = -camPos.y * nFeetPlayerPosInvY;
    float lowerSlabDist  = higherSlabDist - nFeetPlayerPosInvY * CLOUD_THICKNESS;

    // Create a slab as thick as CLOUD_THICKNESS
    float slabNear = min(lowerSlabDist, higherSlabDist);
    float slabFar = max(lowerSlabDist, higherSlabDist);

    // Intersection of the slab and sphere here
    float rayStartDistance = max(slabNear, 0.0);
    float rayEndDistance = min(slabFar, sphereFar);

    // Exit early when out of bounds
    if(rayEndDistance < rayStartDistance) return vec2(0);

    // Get distance inside the cloud
    float distInsideCloud = rayEndDistance - rayStartDistance;
    // This is for fog calculation
    float invCloudFar = 1.0 / cloudDistantFar;

    // Start position and distance in local cloud space
    float startDist = rayStartDistance;
    vec3 startPos = camPos + nFeetPlayerPos * rayStartDistance;

    // Ray in voxel space
    float voxelDist = distInsideCloud * voxelScale;
    vec2 voxelPos = startPos.xz * voxelScale;

    // DDA setup in voxel space
    vec2 stepDir = sign(nFeetPlayerPos.xz);
    vec2 nFeetPlayerPosInvXZ = 1.0 / nFeetPlayerPos.xz;
    vec2 stepSizes = stepDir * nFeetPlayerPosInvXZ;
    vec2 nextDist = (stepDir * 0.5 + 0.5 - fract(voxelPos)) * nFeetPlayerPosInvXZ;

    // Keep track of previous cloud data to complete the shells in the XZ plane
    float closestDist = 0.0;
    vec2 cloudOutput = vec2(0);

    // The actual cap is 64-90 considering the settings used,
    // but I got lazy and capped it at 100 instead fixing the shader crash at startup
    for(uint i = 0u; closestDist < voxelDist && i < 100u; i++){
        // Sample cloud pixels (same texture, same indexing)
        bvec2 currCloudData = lessThan(vec2(0.5), texelFetch(colortex4, ivec2(voxelPos) & 255, 0).xy);

        // If any of the voxels is populated...shading time!
        if(currCloudData.x || currCloudData.y){
            // Convert parametric > world distance
            float currDistance = startDist + closestDist * voxelSize;
            // Local vertical shading
            float currentPosY = camPos.y + nFeetPlayerPos.y * currDistance;
            // Cloud fog
            float cloudFog = currDistance * invCloudFar - 1.0;
            // Cloud shading
            float cloudShade = currentPosY * cloudFog;

            // I'm so pro
            // cloudOutput = max(cloudOutput, vec2(currCloudData) * cloudShade);
            if(currCloudData.x) cloudOutput.x = max(cloudOutput.x, cloudShade);
            if(currCloudData.y) cloudOutput.y = max(cloudOutput.y, cloudShade);
        }

        // Calculate the step's axis first, also fixes backface rendering
        uvec2 stepAxis = uvec2(equal(nextDist, vec2(closestDist)));
        // Find the closest voxel distance
        closestDist = minOf(nextDist);

        // Continue voxel tracing!
        voxelPos += stepAxis * stepDir;
        nextDist += stepAxis * stepSizes;
    }

    // Complete the bottom plane since voxel tracing skips tracing in-between boundries (I'm so pro 2)
    if(nFeetPlayerPos.y < 0){
        // Plane coordinates
        vec3 planePos = camPos + nFeetPlayerPos * rayEndDistance;
        // Sample cloud voxel
        bvec2 currCloudData = lessThan(vec2(0.5), texelFetch(colortex4, ivec2(planePos.xz * voxelScale) & 255, 0).xy);

        // If any of the voxels is populated...shading time!
        if(currCloudData.x || currCloudData.y){
            // Fog is really easy to calculate at this point
            float cloudFog = rayEndDistance * invCloudFar - 1.0;
            // Cloud shading
            float cloudShade = planePos.y * cloudFog;

            // I'm so pro (3)
            // cloudOutput = max(cloudOutput, step(0.5, currCloudData) * cloudShade);
            if(currCloudData.x) cloudOutput.x = max(cloudOutput.x, cloudShade);
            if(currCloudData.y) cloudOutput.y = max(cloudOutput.y, cloudShade);
        }
    }

    return cloudOutput;
}

// Create a common function to render the clouds for portability
vec3 getVoxelClouds(in vec3 sceneCol, in vec3 cloudStartPos0, in vec3 nFeetPlayerPos, in float sphereFar){
    // Get voxelized clouds
    vec2 cloudData = voxelClouds(nFeetPlayerPos, cloudStartPos0, sphereFar);

    #ifdef DOUBLE_LAYERED_CLOUDS
        // Get the 2nd layer of volumetric clouds position by reusing the 1st layer's position
        vec3 cloudStartPos1 = vec3(cloudStartPos0.x - 2048.0, cloudStartPos0.y - SECOND_CLOUD_HEIGHT, cloudStartPos0.z - 2048.0);

        // Variate by swizzling the 2 cloud channels
        // cloudData = voxelClouds(nFeetPlayerPos, cloudStartPos1, sphereFar).yx * (1.0 - cloudData * cloudDepthInverse) + cloudData;
        cloudData = max(voxelClouds(nFeetPlayerPos, cloudStartPos1, sphereFar).yx, cloudData);
    #endif

    #ifdef DYNAMIC_CLOUDS
        float fadeTime = saturate(cos(fragmentFrameTime * FADE_SPEED) + 0.5);

        #if WORLD_WEATHER == 1
            float cloudFinal = mix(mix(cloudData.x, cloudData.y, fadeTime), max(cloudData.x, cloudData.y), rainStrength) * cloudDepthInverse;
        #else
            float cloudFinal = mix(cloudData.x, cloudData.y, fadeTime) * cloudDepthInverse;
        #endif
    #else
        #if WORLD_WEATHER == 1
            float cloudFinal = mix(cloudData.x, max(cloudData.x, cloudData.y), rainStrength) * cloudDepthInverse;
        #else
            float cloudFinal = cloudData.x * cloudDepthInverse;
        #endif
    #endif

    return mix(sceneCol, cloudCol, cloudFinal);
}