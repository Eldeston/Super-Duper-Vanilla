// Texture coordinate derivatives
vec2 dcdx = dFdx(texCoord);
vec2 dcdy = dFdy(texCoord);

#if PBR_MODE > 0 && (defined TERRAIN || defined BLOCK || defined CLRWL_GBUFFERS)
    // Ore overlays (complex materials)
    // These are applied on top of the host block's material, so smoothness can only increase

    // Crystal ores (diamond, emerald, lapis)
    void oreCrystals(inout dataPBR material, in float albedoSum){
        if(material.albedo.r > material.albedo.g || material.albedo.r != material.albedo.b || material.albedo.g > material.albedo.b){
            if(albedoSum > 0.75){
                material.metallic = 0.17;
                material.smoothness = max(material.smoothness, min(0.96, albedoSum * 0.5));
            }
        }
    }

    // Netherrack crystal ores (nether quartz)
    void oreCrystalsNether(inout dataPBR material, in float albedoSum){
        if(material.albedo.r < material.albedo.g * 1.6 && material.albedo.r < material.albedo.b * 1.6){
            material.metallic = 0.17;
            material.smoothness = max(material.smoothness, min(0.93, albedoSum * 0.5));
        }
    }

    // Metal ores (gold, iron, copper)
    void oreMetals(inout dataPBR material, in float albedoSum){
        if(material.albedo.r > material.albedo.g || material.albedo.r != material.albedo.b || material.albedo.g > material.albedo.b){
            if(albedoSum > 0.75){
                material.metallic = 1.0;
                material.smoothness = max(material.smoothness, maxOf(material.albedo.rg) * 0.96);
            }
        }
    }

    // Netherrack metal ores (nether gold)
    void oreMetalsNether(inout dataPBR material){
        if(maxOf(material.albedo.rg) > 0.6){
            material.metallic = 1.0;
            material.smoothness = max(material.smoothness, maxOf(material.albedo.rg) * 0.96);
        }
    }

    // Gilded blackstone
    void oreGilded(inout dataPBR material){
        if(maxOf(material.albedo.rg) > material.albedo.b * 2.0){
            material.metallic = 1.0;
            material.smoothness = max(material.smoothness, maxOf(material.albedo.rg) * 0.96);
        }
    }

    // Redstone (ores and components)
    void oreRedstone(inout dataPBR material){
        if(material.albedo.r > material.albedo.b * 2.4){
            material.emissive = float(material.albedo.r > 0.5) * 0.5;

            material.metallic = 1.0;
            material.smoothness = max(material.smoothness, 0.9);
        }
    }
#endif

// The Integrated PBR calculation
void getPBR(inout dataPBR material, in int id){
    // Assign albedo
    #ifdef CLRWL_GBUFFERS
        // Colorwheel already handled the vertex color, AO and cutout
        material.albedo = clrwlColor;
    #else
        material.albedo = textureGrad(gtexture, texCoord, dcdx, dcdy);
    #endif

    // Make glass ever so slightly transparent (Not yet tho)
    // if(id == 12500) material.albedo.a = max(material.albedo.a, ALPHA_THRESHOLD);

    // Alpha test, discard and return immediately
    if(material.albedo.a < ALPHA_THRESHOLD){ discard; return; }

    // Assign default normal map
    material.normal = TBN[2];

    // Generate bumped normals
    #if (defined TERRAIN || defined WATER || defined BLOCK || defined BLOCK_TRANSLUCENT) && defined NORMAL_GENERATION
        if(id != 11100 && id != 11102 && id != 12101){
            const float autoGenNormPixSize = 1.0 / NORMAL_GENERATION_RESOLUTION;
            vec2 topRightCorner = fract(vTexCoord - autoGenNormPixSize) * vTexCoordScale + vTexCoordPos;
            vec2 bottomLeftCorner = fract(vTexCoord + autoGenNormPixSize) * vTexCoordScale + vTexCoordPos;

            float d0 = sumOf(textureGrad(gtexture, topRightCorner, dcdx, dcdy).rgb);
            float d1 = sumOf(textureGrad(gtexture, vec2(bottomLeftCorner.x, topRightCorner.y), dcdx, dcdy).rgb);
            float d2 = sumOf(textureGrad(gtexture, vec2(topRightCorner.x, bottomLeftCorner.y), dcdx, dcdy).rgb);

            vec2 slopeNormal = d0 - vec2(d1, d2);
            // TBN * fastNormalize(vec3(slopeNormal, 1))
            float lengthInv = inversesqrt(lengthSquared(slopeNormal) + 1.0);
            material.normal = TBN * vec3(slopeNormal * lengthInv, lengthInv);

            // Calculate normal strength
            material.normal = mix(TBN[2], material.normal, NORMAL_STRENGTH);
        }
    #endif

    // Default material if not specified
    material.smoothness = 0.0; material.emissive = 0.0;
    material.metallic = 0.04; material.porosity = 0.0;
    material.ss = 0.0; material.parallaxShd = 1.0;

    #ifdef CLRWL_GBUFFERS
        material.ambient = clrwlAO;
    #endif
    
    #ifdef TERRAIN
        // Apply vanilla AO with it in terrain
        material.ambient = vertexAO;

        // If lava and fire
        if(id == 11100 || id == 12101) material.emissive = 1.0;

        // Foliage and corals
        else if((id >= 10000 && id <= 10800) || (id >= 11200 && id <= 11799) || id == 10900 || id == 11101 || id == 12200) material.ss = 1.0;
    #else
        // For others, don't use vanilla AO
        material.ambient = 1.0;
    #endif

    #ifdef WATER
        // If water
        if(id == 11102){
            material.metallic = 0.02;
            material.smoothness = 0.96;

            #ifdef WATER_FLAT
                material.albedo.rgb = vec3(0.8);
            #endif
        }

        // Nether portal
        else if(id == 12100){
            material.emissive = sumOf(material.albedo.rgb) * 0.33333333;
            material.smoothness = 0.96;
        }
    #endif

    #if PBR_MODE > 0 && (defined ENTITIES || defined ENTITIES_TRANSLUCENT)
        // Basic whole entity emission
        if(id == 20100) material.emissive = cubed(sumOf(material.albedo.rgb) * 0.33333333);

        // Iron golem
        else if(id == 20101){
            // Metallic parts only
            if(material.albedo.b * 2.0 > material.albedo.g){
                material.metallic = 1.0;
                material.smoothness = sumOf(material.albedo.rgb) * 0.3 + 0.06;
            }

            if(material.albedo.r > material.albedo.g * 2.0 && material.albedo.r > material.albedo.b * 2.0) material.emissive = squared(material.albedo.r);
        }

        // Snow golem
        else if(id == 20102){
            float materialSnow = sumOf(material.albedo.rgb) * 0.33333333 * 0.45;
            material.ss = materialSnow;

            #if PBR_MODE == 2 && defined ROUGH_REFLECTIONS
                material.smoothness = materialSnow;
            #endif
        }

        // End crystal
        else if(id == 20200) material.emissive = float(material.albedo.r > sumOf(material.albedo.gb) * 0.5);

        // Charged creeper
        else if(id == 20201) material.emissive = float(material.albedo.b > material.albedo.g);

        // Copper golem, same copper as the copper blocks with emissive yellow eyes
        else if(id == 20202){
            material.metallic = 1.0;
            material.smoothness = maxOf(material.albedo.rg) * 0.96;
        }
    #endif

    #if PBR_MODE > 0
        #if defined TERRAIN || defined BLOCK
            float albedoSum = sumOf(material.albedo.rgb);
            float albedoMax = maxOf(material.albedo.rgb);
            float albedoMin = minOf(material.albedo.rgb);

            // Glow berries
            if(id == 10001) material.emissive = sumOf(material.albedo.rg) > material.albedo.g * 2.0 ? smoothstep(0.3, 0.9, albedoMax) : material.emissive;

            // Fungus
            else if(id == 10002 || id == 10601 || id == 12102) material.emissive = float(sumOf(material.albedo.rg) > 1);

            // Torch flower
            else if(id == 10602 || id == 12103) material.emissive = squared(material.albedo.r * 0.5) * float(material.albedo.r > 0.6);

            /// -------------------------------- /// Emissive blocks /// -------------------------------- ///

            // Frog lights
            else if(id == 12300){
                material.emissive = cubed(max(0.0, albedoSum * 1.33333332 - 3.0));

                material.smoothness = 0.9;
            }

            // Reflective light emitting blocks and redstone lamps
            else if(id == 12301){
                material.emissive = saturate(albedoSum * 1.33333332 - 2.0);

                material.smoothness = 0.9;
            }

            // Creaking heart
            else if(id == 12302){
                material.emissive = saturate(squared((material.albedo.r + material.albedo.g) * 0.66666667) - material.albedo.b);
            }

            // Redstone block
            else if(id == 12303){
                material.emissive = material.albedo.r * 0.25;

                material.metallic = 1.0;
                material.smoothness = 0.9 * fastSqrt(material.albedo.r);
            }

            // Amethyst
            else if(id == 12305 || id == 12306){
                float amethystAverage = albedoSum * 0.33333333;
                float amethystLumaSquared = squared(amethystAverage);
                float amethystLumaSquaredSquared = squared(amethystLumaSquared);
                material.emissive = amethystLumaSquaredSquared * (id == 12305 ? amethystLumaSquared * amethystLumaSquaredSquared : amethystLumaSquaredSquared * 0.25);
                
                material.metallic = 0.17;
                material.smoothness = amethystAverage * 0.6 + 0.3;
            }

            /// -------------------------------- /// Metallic blocks /// -------------------------------- ///

            // Dark metals
            else if(id == 12400){
                material.metallic = 1.0;
                material.smoothness = albedoSum * 0.1999 + 0.4;
            }

            // Metal blocks
            else if(id == 12401){
                material.metallic = 1.0;
                material.smoothness = albedoSum * 0.3 + 0.06;
            }

            // Copper blocks
            else if(id == 12402 || id == 12403){
                material.metallic = 1.0;
                material.smoothness = maxOf(material.albedo.rg) * 0.96;

                if(id == 12403){
                    // material.emissive = min(1.0, squared(max(0.0, squared(material.albedo.r * material.albedo.g) * (squared(material.albedo.b) * 0.5 + 0.5) - 0.1) * 2.0));
                    material.emissive = max(0.0, hermiteMix(0.45, 1.0, material.albedo.r * material.albedo.g));
                    if(material.albedo.r > material.albedo.g * 2.0 && material.albedo.r > material.albedo.b * 2.0) material.emissive = squared(material.albedo.r);
                }
            }

            /// -------------------------------- /// Smooth blocks /// -------------------------------- ///

            // Crystal blocks, obsidian and its variants
            else if(id == 12501 || id == 13300){
                // Base
                material.metallic = 0.17;
                material.smoothness = fastSqrt(min(0.8, albedoSum));

                // Obsidian overlays
                if(id == 13300) material.emissive = cubed(albedoMax);
            }

            /// -------------------------------- /// Stone families and their ores /// -------------------------------- ///
            // Each family has its base block (simple) first, then its ore variants (complex) overlaid on top

            // Stone and its ores
            else if(id == 12502 || id == 12600 || id == 12700 || id == 12800){
                // Base
                #if PBR_MODE == 2 && defined ROUGH_REFLECTIONS
                    material.smoothness = albedoMin * 0.6;
                #endif

                // Ore overlays
                if(id == 12600) oreCrystals(material, albedoSum);
                else if(id == 12700) oreMetals(material, albedoSum);
                else if(id == 12800) oreRedstone(material);
            }

            // Deepslate and its ores
            else if(id == 12503 || id == 12602 || id == 12703 || id == 12801){
                // Base
                #if PBR_MODE == 2 && defined ROUGH_REFLECTIONS
                    material.smoothness = albedoMax * 0.75;
                #endif

                // Ore overlays
                if(id == 12602) oreCrystals(material, albedoSum);
                else if(id == 12703) oreMetals(material, albedoSum);
                else if(id == 12801) oreRedstone(material);
            }

            #if PBR_MODE == 2 && defined ROUGH_REFLECTIONS
                // Granite
                else if(id == 12504) material.smoothness = albedoMax * 0.6;

                // Diorite
                else if(id == 12505) material.smoothness = albedoMin * 0.45;

                // Andesite
                else if(id == 12506) material.smoothness = albedoMin * 0.6;

                // Tuff
                else if(id == 12507) material.smoothness = albedoMax * 0.6;
            #endif

            // Blackstone and its ores
            else if(id == 12508 || id == 12702){
                // Base
                #if PBR_MODE == 2 && defined ROUGH_REFLECTIONS
                    material.smoothness = albedoMax * 0.75;
                #endif

                // Ore overlays
                if(id == 12702) oreGilded(material);
            }

            #if PBR_MODE == 2 && defined ROUGH_REFLECTIONS
                // Basalt
                else if(id == 12509) material.smoothness = albedoMax * 0.6;

                // Quartz
                else if(id == 12510) material.smoothness = albedoMin * 0.75;

                // Purpur
                else if(id == 12511) material.smoothness = albedoMax * 0.9;

                // Calcite
                else if(id == 12512) material.smoothness = albedoMin * 0.45;

                // Prismarine
                else if(id == 12513) material.smoothness = albedoMax * 0.9;

                // Sulfur
                else if(id == 12514) material.smoothness = albedoMax * 0.6;

                // Cinnabar
                else if(id == 12515) material.smoothness = albedoMax * 0.6;
            #endif


            // Ice blocks
            else if(id == 12516){
                material.ss = albedoMax;

                material.smoothness = albedoSum * 0.33333333 * 0.96;
            }

            // Snow blocks
            else if(id == 12517){
                float materialSnow = albedoSum * 0.33333333 * 0.45;
                material.ss = materialSnow;

                #if PBR_MODE == 2 && defined ROUGH_REFLECTIONS
                    material.smoothness = materialSnow;
                #endif
            }

            // Soil blocks and netherrack ores
            else if(id == 12518 || id == 12521 || id == 12601 || id == 12701){
                // Base
                #if PBR_MODE == 2 && defined ROUGH_REFLECTIONS
                    material.smoothness = fastSqrt(albedoMax) * 0.3;
                #endif

                // Snow block
                if(id == 12521 && albedoSum > 2.0){
                    float materialSnow = albedoSum * 0.33333333 * 0.45;
                    material.ss = materialSnow;

                    #if PBR_MODE == 2 && defined ROUGH_REFLECTIONS
                        material.smoothness = materialSnow;
                    #endif
                }

                // Ore overlays
                else if(id == 12601) oreCrystalsNether(material, albedoSum);
                else if(id == 12701) oreMetalsNether(material);
            }

            #if PBR_MODE == 2 && defined ROUGH_REFLECTIONS
                // Concrete & terracotta blocks
                else if(id == 12519) material.smoothness = fastSqrt(albedoSum * 0.33333333) * 0.15 + 0.3;
            #endif

            // Static flora
            else if(id == 12520) material.ss = fastSqrt(albedoSum) * 0.33333333;

            /// -------------------------------- /// Pyro emissives /// -------------------------------- ///

            else if(id == 12900) material.emissive = smoothen(max(0.0, albedoMax - 0.75) * 4.0);
            else if(id == 10801 || id == 12901) material.emissive = squared(squared(saturate(albedoSum * 0.83333333 - 1)));

            /// -------------------------------- /// Redstone emissives /// -------------------------------- ///

            // Redstone components (Re-use oreRedstone)
            else if(id == 13000) oreRedstone(material);

            // Redstone wire
            else if(id == 13001){
                material.emissive = squared(vertexColor.r) * 0.25;

                material.metallic = 1.0;
                material.smoothness = vertexColor.r * 0.45;
            }

            // Rails
            else if(id == 13002){
                if(material.albedo.r < material.albedo.g * 1.6 && material.albedo.r < material.albedo.b * 1.6){
                    material.metallic = 1.0;
                    material.smoothness = albedoSum * 0.32;
                }
            }

            /// -------------------------------- /// Bioluminescent /// -------------------------------- ///

            // Glow lichen
            else if(id == 13100) material.emissive = material.albedo.r > material.albedo.b ? 1.0 : 0.0;

            // Stems
            else if(id == 13101) material.emissive = material.albedo.r < 0.1 ? albedoMax * 0.72 : material.emissive;
            else if(id == 13102) material.emissive = material.albedo.b < 0.16 && material.albedo.r > 0.4 ? albedoMax * 0.72 : material.emissive;

            // Chorus (plant and flowers), subsurface-like bamboo with per-type emission
            else if(id == 13103 || id == 13104 || id == 13107){
                material.ss = fastSqrt(albedoSum) * 0.33333333;

                // Mature flower
                if(id == 13103) material.emissive = float(sumOf(material.albedo.rg) > 1.1);
                // Growing flower
                else if(id == 13104) material.emissive = exp(sumOf(material.albedo.gb) * 8.0 - 16.0);
            }

            // Common sculk
            else if(id == 13105){
                material.emissive = cubed(material.albedo.b);

                material.smoothness = 0.45;
            }

            // Uncommon sculk
            else if(id == 13106){
                material.emissive = cubed(material.albedo.b);

                material.smoothness = 0.45;
            }

            /// -------------------------------- /// Crystal /// -------------------------------- ///

            // Beacon
            else if(id == 13200) material.emissive = exp(albedoSum * 2.66666664 - 8.0);

            // End portal frame
            else if(id == 13201) material.emissive = sumOf(material.albedo.gb) > material.albedo.r * 2.0 ? squared(saturate((material.albedo.g - material.albedo.b) * 4.0)) : 0.0;

        #endif

        #if defined WATER || defined BLOCK
            // Glass, and jelly blocks
            if(id == 12500) material.smoothness = fastSqrt(maxOf(material.albedo.rgb)) * 0.81 + 0.15;

            // Translucent jelly blocks
            else if(id == 12550){
                float materialJelly = sumOf(material.albedo.rgb) * 0.33333333 * 0.96;
                material.ss = squared(materialJelly);

                material.smoothness = fastSqrt(materialJelly);
            }

            // Transparent ice blocks
            else if(id == 12551){
                float materialIce = maxOf(material.albedo.rgb) * 0.96;
                material.ss = materialIce;

                material.smoothness = materialIce;
            }
        #endif

        #ifdef BLOCK
            // Raid den crystal (Modded)
            if(id == 12304){
                material.emissive = cubed(maxOf(material.albedo.rgb)) * 0.25;

                material.smoothness = 0.9;
            }
        #endif
    #endif

    #if COLOR_MODE == 0
        #ifndef CLRWL_GBUFFERS
            material.albedo.rgb *= vertexColor;
        #endif
    #elif COLOR_MODE == 1
        material.albedo.rgb = vec3(1);
    #elif COLOR_MODE == 2
        material.albedo.rgb = vec3(0);
    #elif COLOR_MODE == 3
        material.albedo.rgb = vertexColor;
    #endif
}