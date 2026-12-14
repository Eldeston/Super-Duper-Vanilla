#ifdef BORDER_FOG
    // Modified Complementary border fog calculation, thanks Emin!
    float getBorderFog(in float playerPosLength){
        return exp2(-exp2(playerPosLength / borderFar * 21.0 - 18.0));
    }
#endif

// Ground fog calculation from this Stack Exchange post, variables has been renamed for their respective purpose
// https://www.bing.com/search?q=ground+fog+shader&qs=n&form=QBRE&sp=-1&lq=0&pq=&sc=0-0&sk=&cvid=CEF589A66F844D48A5D56923DDBF4540&ghsh=0&ghacc=0&ghpl=&ntref=1
float getAtmosphericFog(in float nPlayerPosY, in float worldPosY, in float playerPosLength, in float totalDensity, in float verticalFogDensity){
    return (totalDensity / verticalFogDensity) * exp2(-worldPosY * verticalFogDensity) * (1.0 - exp2(-playerPosLength * nPlayerPosY * verticalFogDensity)) / nPlayerPosY;
}

float getFogFactor(in float viewDist, in float nEyePlayerPosY, in float worldPosY){
    float verticalFogDensity = worldFogVerticalDensity();
    float totalFogDensity = worldFogTotalDensity();

    float verticalFogMult = 0.2;
    float totalFogMult = TAU;

    #if WORLD_WEATHER == 1
        if(isEyeInWater == 0){
            verticalFogMult = 1.0 - rainStrength * 0.8;
            totalFogMult = rainStrength * eyeBrightFact * PI + 1.0;
        }
    #else
        if(isEyeInWater == 0){
            verticalFogMult = 1.0;
            totalFogMult = 1.0;
        }
    #endif

    verticalFogDensity *= verticalFogMult;
    totalFogDensity *= totalFogMult;

    // Return fog, need to cap world position to prevent further fogging
    return min(1.0, getAtmosphericFog(nEyePlayerPosY, max(0.0, worldPosY), viewDist, totalFogDensity, verticalFogDensity) * (GROUND_FOG_STRENGTH + GROUND_FOG_STRENGTH * isEyeInWater));
}