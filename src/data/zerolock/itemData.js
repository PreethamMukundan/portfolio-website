// ZeroLock mechanic post. Block types: see src/components/ArticleBlocks.jsx

export default {
  id: 'itemdata',
  title: 'Item Data Pipeline: From an API to Playable Items With Zero Hand Setup',
  subtitle: 'A Python importer that builds item assets, stats, actives and passive procs, and one gameplay effect that powers every item\'s stats.',
  description: 'An end-to-end item pipeline: Python turns external item data into Unreal data assets and a shop table, and a single SetByCaller gameplay effect applies every item\'s stats with no per-item GE.',
  featured: true,
  readTime: '9 min read',
  tags: ['Unreal Engine 5', 'C++', 'Python', 'Editor Scripting', 'GAS', 'Data-Driven Design'],
  media: ['/assets/videos/ZeroLock/itemdata.mp4'],
  blocks: [
    { type: 'p', text: '**ZeroLock** has well over a hundred shop items. Making each one by hand (a data asset, a gameplay effect, an icon, a table row, an ability for actives) would take weeks and drift out of sync the first time a number changed. So items are **generated**: a Python importer reads item data from an external API and builds everything, and the runtime is designed so items need no per-item assets at all.' },

    { type: 'h', text: 'The pipeline' },
    { type: 'steps', items: [
      { title: 'Fetch', text: '`build_items.py` downloads the item data (cached locally, `--refresh` to re-download).' },
      { title: 'Translate', text: 'Each item\'s properties are mapped to ZeroLock stats, active abilities and passive procs. Anything that can\'t be expressed yet is reported, not guessed.' },
      { title: 'Write `items.json` and a report', text: 'Every item is marked `complete`, `partial` or `unsupported`, with what it still needs. Only complete items go in the shop by default.' },
      { title: 'Import into Unreal', text: '`ue_import_items.py` runs inside the editor: creates or updates `DA_<id>` data assets by type and tier, placeholder icons, the `DT_ZL_Items` table, and the input actions for active item keys.' },
      { title: 'Play', text: 'The shop reads the table; buying applies stats through one shared gameplay effect.' },
    ]},

    { type: 'h', text: 'Mapping source data to game stats' },
    { type: 'p', text: 'The translation table is the heart of the importer. Each source property maps to a ZeroLock stat and a description template, so descriptions are generated from the same numbers the game uses:' },
    { type: 'code', language: 'python', caption: 'Tools/ItemImporter/build_items.py', code:
`STATS = {
    'MODIFIER_VALUE_HEALTH_MAX':                ('MaxHealth',         '+{} Max Health'),
    'MODIFIER_VALUE_WEAPON_DAMAGE_INCREASE':    ('WeaponDamage',      '+{}% Weapon Damage'),
    'MODIFIER_VALUE_TECH_POWER':                ('SpiritPower',       '+{} Spirit Power'),
    'MODIFIER_VALUE_BULLET_ARMOR_DAMAGE_RESIST':('WeaponResist',      '+{}% Bullet Resist'),
    'MODIFIER_VALUE_BULLET_LIFESTEAL':          ('WeaponLifesteal',   '+{}% Bullet Lifesteal'),
    'MODIFIER_VALUE_COOLDOWN_REDUCTION_PERCENTAGE': ('CooldownReduction', '+{}% Cooldown Reduction'),
    'MODIFIER_VALUE_AMMO_CLIP_SIZE_PERCENT':    ('AmmoPercent',       '+{}% Ammo'),
    'MODIFIER_VALUE_FIRE_RATE':                 ('FireRatePercent',   '+{}% Fire Rate'),
    # ...
}

def read_stats(item):
    """(stats, description lines, API stats with no EZL_ItemStat yet)."""
    properties = item.get('properties') or {}
    stats, lines, missing = [], [], []
    seen = set()
    for section in item.get('tooltip_sections') or []:
        if section.get('section_type') != 'innate':
            continue
        for key in section_properties(section):
            prop = properties.get(key)
            if key in seen or not isinstance(prop, dict):
                continue
            seen.add(key)
            kind = prop.get('provided_property_type')
            value = number(prop.get('value'))
            if not kind or value == 0:
                continue
            if kind in STATS:
                stat, label, *scale = STATS[kind]
                stats.append({'stat': stat, 'value': value * (scale[0] if scale else 1)})
                lines.append(label.format(f'{value:g}').replace('+-', '-'))
            else:
                missing.append(kind.replace('MODIFIER_VALUE_', ''))
    return stats, lines, missing` },

    { type: 'h', text: 'Passive effects as recipes' },
    { type: 'p', text: 'Passive item effects ("bonus damage at long range", "slow after N hits") are described as **proc recipes**: a trigger, conditions and actions. A string value means "read this property from the source", and a missing property stops the build, so a typo can never ship as a silent 0:' },
    { type: 'code', language: 'python', caption: 'Tools/ItemImporter/build_items.py · PROC_RECIPES', code:
`PROC_RECIPES = {
    'upgrade_close_range': [{
        'trigger': 'BulletHit',
        'max_range': 'CloseRangeBonusDamageRange',
        'bonus_damage_percent': 'CloseRangeBonusWeaponPower',
    }],
    'upgrade_long_range': [{
        'trigger': 'BulletHit',
        'min_range': 'LongRangeBonusWeaponPowerMinRange',
        'bonus_damage_percent': 'LongRangeBonusWeaponPower',
    }],
    'upgrade_slowing_bullets': [{
        'trigger': 'BulletHit',
        'build_up_hits': 'BuildUpPerShot',
        'target_stats': [('MoveSlowPercent', '-SlowPercent')],
        'duration': 'SlowDuration',
    }],
    # ...
}` },
    { type: 'p', text: 'At runtime those become `FZL_ItemProc` structs on the item, executed by a server-side `UZL_ItemProcComponent` on the hero. No item needs its own ability or effect Blueprint.' },

    { type: 'h', text: 'Building assets inside the editor' },
    { type: 'p', text: 'The second script runs in Unreal\'s Python environment. It\'s idempotent: an existing asset is loaded and updated in place, so references from other assets survive a re-import:' },
    { type: 'code', language: 'python', caption: 'Tools/ItemImporter/ue_import_items.py', code:
`def asset_path(item):
    return f"{BASE}/{item['type']}/Tier{item['tier']}/DA_{item['id']}"


def load_or_create_item(item):
    path = asset_path(item)
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        return unreal.load_asset(path)
    factory = unreal.DataAssetFactory()
    factory.set_editor_property('data_asset_class', unreal.Zero_Item_data)
    package, name = path.rsplit('/', 1)
    return unreal.AssetToolsHelpers.get_asset_tools().create_asset(
        name, package, unreal.Zero_Item_data, factory)


def make_stats(entries):
    values = []
    for entry in entries:
        value = unreal.ZL_ItemStatValue()
        value.set_editor_property('stat', enum_member(unreal.ZL_ItemStat, entry['stat']))
        value.set_editor_property('value', entry['value'])
        values.append(value)
    return values` },

    { type: 'h', text: 'The item data asset' },
    { type: 'p', text: 'Everything an item can do is plain data on one `UPrimaryDataAsset`: stats, an optional active, imbue bonuses, procs and upgrade links:' },
    { type: 'code', language: 'cpp', caption: 'Public/Items/Zero_Item_data.h', code:
`UCLASS()
class ZEROLOCK_API UZero_Item_data : public UPrimaryDataAsset
{
    GENERATED_BODY()

public:
    UPROPERTY(EditAnywhere, BlueprintReadWrite) FName ItemID;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) int32 Cost = 0;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float SellRefundPercent = 0.5f;

    /** Stat bonuses while owned, applied through UZL_GE_ItemStats. Needs no effect asset. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite) TArray<FZL_ItemStatValue> Stats;

    /** The item's key: takes one of the four active slots while owned. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite) FZL_ActiveItem Active;

    /** Buying asks which ability the item goes on. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite) bool bImbue = false;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) TArray<FZL_ItemStatValue> ImbueStats;

    /** Passive effects while owned, run by UZL_ItemProcComponent. */
    UPROPERTY(EditAnywhere, BlueprintReadWrite) TArray<FZL_ItemProc> Procs;

    UPROPERTY(EditAnywhere, BlueprintReadWrite) EZeroLockItemType ItemType;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) EZeroLockItemTier ItemTierType;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) TArray<UZero_Item_data*> NextItemsToUpgrade;

    bool IsActiveItem() const { return Active.Target != EZL_ActiveItemTarget::None; }
};` },

    { type: 'h', text: 'One gameplay effect for every item' },
    { type: 'p', text: 'This is the piece that removed hundreds of assets. `UZL_GE_ItemStats` is a single Infinite gameplay effect with one **SetByCaller** modifier per stat. When an item is bought, the inventory makes a spec of it and fills in every stat\'s magnitude from the item\'s `Stats` list:' },
    { type: 'code', language: 'cpp', caption: 'Items/ZL_GE_ItemStats.cpp · SetMagnitudes', code:
`void UZL_GE_ItemStats::SetMagnitudes(FGameplayEffectSpec& Spec, const TArray<FZL_ItemStatValue>& Stats)
{
    for (const ZLItemStats::FStatDefinition& Definition : ZLItemStats::GetDefinitions())
    {
        float Total = 0.f;
        for (const FZL_ItemStatValue& Value : Stats)
        {
            if (Value.Stat == Definition.Stat)
            {
                Total += Value.Value;
            }
        }

        // Multiply and divide modifiers count from 1, so +20% is 1.2 and no bonus is 1.
        const float Magnitude = ZLItemStats::IsPercentOfBase(Definition) ? 1.f + Total / 100.f : Total;
        Spec.SetSetByCallerMagnitude(ZLItemStats::GetDataName(Definition.Stat), Magnitude);
    }
}` },
    { type: 'p', text: 'Flat stats add, percent-of-base stats multiply, and fire rate *divides* because the attribute is seconds between shots. A timed variant of the same effect powers active items that grant temporary stats.' },

    { type: 'h', text: 'The result' },
    { type: 'list', items: [
      '**Zero manual asset setup.** A re-import rebuilds every item, table row and key binding.',
      '**No per-item gameplay effects.** One SetByCaller effect and one proc component cover every stat and passive.',
      '**Honest reporting.** Items the game can\'t fully support yet are flagged in a report and kept out of the shop, instead of shipping half-working.',
      '**Fast balancing.** Changing a number upstream and re-running the importer updates the asset, the description and the shop together.',
    ]},
  ],
}
