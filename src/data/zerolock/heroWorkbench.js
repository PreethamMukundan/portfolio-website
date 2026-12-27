// ZeroLock mechanic post. Block types: see src/components/ArticleBlocks.jsx

export default {
    id: 'hero-workbench',
    description: 'A custom Slate editor tool that shows every hero\'s abilities, mesh, weapon, stats and curve tables in one tab, with reflection-driven checks and a project-wide audit.',
    title: 'Hero Workbench: A Custom Unreal Editor Tool for Hero Setup and Auditing',
    subtitle: 'One Slate tab for every hero\'s abilities, mesh, weapon, stats and curve tables, plus a project-wide audit that catches setup mistakes before a match does.',
    date: '2026-11-23',
    readTime: '15 min read',
    tags: ['Unreal Engine 5', 'C++', 'Editor Tools', 'Slate', 'Reflection', 'GAS'],
    media: ['/assets/videos/ZeroLock/HeroWorkbench.mp4'],
    blocks: [
      { type: 'p', text: 'A hero in **ZeroLock** is spread across a lot of assets: a hero Blueprint, a data asset for hero select, ten-plus ability Blueprints, projectiles, an anim set, montages, a default gameplay effect for base stats and a curve table for per-level values. Checking one hero meant opening a dozen editors. Mistakes, like a cooldown with no cooldown tag, or one hero playing another hero\'s melee animation, only showed up in a match.' },
      { type: 'p', text: 'So I built the **Hero Workbench**: a single editor tab that shows everything about a hero, lets you edit it in place, and runs a set of checks that flag problems as you work.' },

      { type: 'h', text: 'What it does' },
      { type: 'list', items: [
        '**Hero list** read from the same data table hero select uses, each hero tagged with its error and warning counts.',
        '**Seven pages**: Overview, Abilities, Mesh & Anim, Weapon, Base Stats, Curve Table and a project-wide Audit.',
        '**Edit in place** with Unreal\'s own details panels, filtered to what matters on each page. Edits mark assets dirty and placed instances update immediately.',
        '**Checks re-run after every edit**, so badges update as you fix things.',
        '**CSV export** of every ability\'s tunables for balance comparison in a spreadsheet.',
        '**Console commands** (`ZL.Workbench.*`) for scripted fixes, reusing the same logic as the buttons.',
      ]},

      { type: 'h', text: 'Architecture: logic with no UI' },
      { type: 'p', text: 'Everything lives in an editor-only module, so none of it ships in a packaged game. About 3,600 lines, split deliberately:' },
      { type: 'table', headers: ['File', 'Role'], rows: [
        ['ZL_HeroAudit.h/.cpp', 'The model and the logic, no Slate: finding heroes and slots, every check, the audit, CSV export, curve and stats helpers'],
        ['SZL_HeroWorkbench.h/.cpp', 'The Slate widget: layout, seven pages, lists, details panels, button handlers'],
        ['ZL_WorkbenchCommands.cpp', 'Console commands that call the same audit functions'],
        ['ZeroEditorModule.cpp', 'Menu extender and nomad tab spawner'],
      ]},
      { type: 'p', text: 'Because the audit code knows nothing about the UI, the console commands and CSV export reuse it for free, and a commandlet or automation test could too. The public surface is a plain namespace:' },
      { type: 'code', language: 'cpp', caption: 'HeroWorkbench/ZL_HeroAudit.h', code:
`/** Editor-only data gathering and checks for the hero workbench and the CSV export. */
namespace ZLHeroAudit
{
    /** Heroes from the game instance's hero table (in table order), then, if bIncludeUnlisted,
     *  every other hero Blueprint. Each entry is already audited. */
    TArray<TSharedPtr<FZL_HeroEntry>> GatherHeroes(bool bIncludeUnlisted);
    void AuditHero(FZL_HeroEntry& Hero);
    void AuditAbility(UClass* AbilityClass, const FString& Hero, const FString& SlotLabel,
                      bool bExpectsCooldown, TArray<FZL_AuditIssue>& Out);

    /** Hero issues + unused ability Blueprints + shipping content referencing dev-only assets. */
    TArray<FZL_AuditIssue> AuditProject(const TArray<TSharedPtr<FZL_HeroEntry>>& Heroes);
    bool ExportCSV(const FString& Dir, const TArray<TSharedPtr<FZL_HeroEntry>>& Heroes,
                   const TArray<FZL_AuditIssue>& Issues, FString& OutError);

    /** Reflection helpers: read a property by name, so protected members and BP variables work too. */
    UObject* GetObjectProperty(const UObject* Object, FName Name);
    UClass*  GetClassProperty(const UObject* Object, FName Name);
    bool     GetFloatProperty(const UObject* Object, FName Name, float& OutValue);
    bool     GetBoolProperty(const UObject* Object, FName Name, bool& OutValue);

    /** Moves every constant ability value into Table as <Ability>_<Property> rows. */
    int32 LinkHeroValuesToTable(const FZL_HeroEntry& Hero, UCurveTable* Table, int32 NumLevels = 4);
    UClass* CopyDefaultEffectForHero(const FZL_HeroEntry& Hero, FString& OutError);
    void MarkClassDefaultsEdited(UObject* Object);
}` },

      { type: 'h', text: 'Registering the tab' },
      { type: 'p', text: 'On startup the module adds a ZeroLock menu to the Level Editor and registers a **nomad tab**, which can dock anywhere or float on a second monitor. Unreal remembers its position in the editor layout by name:' },
      { type: 'code', language: 'cpp', caption: 'ZeroEditorModule.cpp · StartupModule', code:
`FGlobalTabmanager::Get()->RegisterNomadTabSpawner(SZL_HeroWorkbench::TabName,
    FOnSpawnTab::CreateLambda([](const FSpawnTabArgs&)
    {
        return SNew(SDockTab)
            .TabRole(ETabRole::NomadTab)
            [
                SNew(SZL_HeroWorkbench)
            ];
    }))
    .SetDisplayName(LOCTEXT("HeroWorkbenchTab", "Hero Workbench"))
    .SetMenuType(ETabSpawnerMenuType::Hidden);   // opened from the ZeroLock menu instead

// Menu entry: focuses the tab if it's already open instead of making a second one.
FGlobalTabmanager::Get()->TryInvokeTab(SZL_HeroWorkbench::TabName);` },

      { type: 'h', text: 'A data model that never gets saved' },
      { type: 'p', text: 'The model is plain C++ structs, not `USTRUCT`s: they\'re rebuilt from assets whenever needed, so they don\'t need reflection. They hold weak pointers and soft paths so a stale entry can never keep an asset loaded. Severity is an ordered enum, so lists sort errors first with a simple `>`:' },
      { type: 'code', language: 'cpp', caption: 'HeroWorkbench/ZL_HeroAudit.h', code:
`enum class EZL_AuditSeverity : uint8 { Info, Warning, Error };

struct FZL_AuditIssue
{
    EZL_AuditSeverity Severity = EZL_AuditSeverity::Warning;
    FString Hero;            // empty for project-wide issues
    FString Context;         // a slot, "Mesh", "Weapon", an asset name
    FString Message;
    FSoftObjectPath Asset;   // opened on double-click; resolved only then
};

/** One ability property on the hero class (Ability_1, UltimateAbility, DefaultAbilities[2]...). */
struct FZL_AbilitySlot
{
    FName PropertyName;
    FString Label;
    TSubclassOf<UBaseGameplayAbility> AbilityClass;
    bool bExpectsCooldown = false;   // secondary, abilities 1/2, ultimate
    bool bFromArray = false;         // listed after the single slots
    TArray<FZL_AuditIssue> Issues;
};

struct FZL_HeroEntry
{
    FString Name;
    TWeakObjectPtr<UZL_Character_Data_Asset> Data;
    TSubclassOf<AZeroLockCharacter> HeroClass;
    TWeakObjectPtr<UBlueprint> Blueprint;
    bool bInHeroList = false;
    TArray<FZL_AbilitySlot> Slots;
    TArray<FZL_AuditIssue> Issues;   // every issue, slot issues included

    int32 CountIssues(EZL_AuditSeverity Severity) const;   // feeds the E/W badges
    AZeroLockCharacter* GetHeroCDO() const;
};` },

      { type: 'h', text: 'Reading Blueprints through reflection' },
      { type: 'p', text: 'The most important design choice: the tool reads most settings **by property name** through Unreal\'s reflection system instead of including headers and touching C++ members. Three reasons:' },
      { type: 'list', items: [
        '**Protected members.** Things like the fire ability\'s `ProjectileClass` or a gameplay effect modifier\'s magnitude are protected. Reflection reads them without adding getters to game code.',
        '**Blueprint-only data.** Variables added in a Blueprint have no C++ member, but they are `FProperty`s on the generated class, so reflection sees them the same way.',
        '**Header weight.** The game instance header drags in online subsystem headers the editor module can\'t compile against. Reading the hero table by name avoids the include entirely.',
      ]},
      { type: 'code', language: 'cpp', caption: 'ZL_HeroAudit.cpp', code:
`UObject* GetObjectProperty(const UObject* Object, FName Name)
{
    const FObjectPropertyBase* Property =
        Object ? FindFProperty<FObjectPropertyBase>(Object->GetClass(), Name) : nullptr;
    return Property ? Property->GetObjectPropertyValue_InContainer(Object) : nullptr;
}` },
      { type: 'p', text: 'A missing property or wrong type returns null instead of crashing. All editing works on the **class default object (CDO)**, exactly what the Blueprint editor\'s Class Defaults panel edits, which is why changes survive a recompile.' },

      { type: 'h', text: 'Finding ability slots without hard-coding them' },
      { type: 'p', text: 'The tool has no list of slot names. It walks every property on the hero class and treats any `TSubclassOf` of a gameplay ability as a slot, and any array of those as one slot per element. Add a new slot in C++ or in a Blueprint and it shows up with no tool changes.' },
      { type: 'code', language: 'cpp', caption: 'ZL_HeroAudit.cpp · AuditHero', code:
`for (TFieldIterator<FProperty> It(Hero.HeroClass); It; ++It)
{
    if (const FClassProperty* ClassProp = CastField<FClassProperty>(*It))
    {
        if (!ClassProp->MetaClass ||
            !ClassProp->MetaClass->IsChildOf(UBaseGameplayAbility::StaticClass()))
            continue;

        FZL_AbilitySlot& Slot = Hero.Slots.AddDefaulted_GetRef();
        Slot.PropertyName = It->GetFName();
        Slot.Label = FName::NameToDisplayString(It->GetName(), false); // "Ability_1" -> "Ability 1"
        Slot.AbilityClass = Cast<UClass>(ClassProp->GetObjectPropertyValue_InContainer(CDO));
    }
    // TArray<TSubclassOf<...>> handled with FScriptArrayHelper
}` },

      { type: 'h', text: 'Checks that catch real bugs' },
      { type: 'p', text: 'Every check ends in one `AddIssue(Severity, Hero, Context, Message, Asset)` call. The asset is what a double-click opens, so each issue points straight at the thing to fix. A few I\'m happy with:' },
      { type: 'list', items: [
        '**Wrong skeleton**: catches "Pocket plays Lash\'s melee" by comparing each montage\'s skeleton to the hero mesh, only reporting when they\'re not editor-compatible.',
        '**Cooldown without tags**: the cooldown never blocks the ability or shows on the HUD. Error.',
        '**Missing curve row**: a value points at a curve table row that doesn\'t exist, so the game silently reads 0. Error.',
        '**Current above Max**: a hero starting with 50 ammo out of 30.',
        '**Debug flags left on**: a generic rule (any editable bool with "Debug" in the name that\'s true), so future flags are caught without code changes.',
        '**Prototype asset leaks**: a project-wide dependency scan through the Asset Registry that flags shipping content referencing developer-only folders, without loading a single asset.',
      ]},
      { type: 'p', text: 'Here\'s the helper and the skeleton check. Note it only reports when the skeletons differ **and** aren\'t editor-compatible, so shared-skeleton setups don\'t raise false alarms:' },
      { type: 'code', language: 'cpp', caption: 'ZL_HeroAudit.cpp · AddIssue / CheckSkeleton', code:
`void AddIssue(TArray<FZL_AuditIssue>& Out, EZL_AuditSeverity Severity, const FString& Hero,
              const FString& Context, const FString& Message, UObject* Asset)
{
    FZL_AuditIssue& Issue = Out.AddDefaulted_GetRef();
    Issue.Severity = Severity;
    Issue.Hero = Hero;
    Issue.Context = Context;
    Issue.Message = Message;
    Issue.Asset = FSoftObjectPath(Asset);
}

void CheckSkeleton(TArray<FZL_AuditIssue>& Out, const FString& Hero, const FString& Context,
                   UAnimationAsset* Anim, const USkeleton* MeshSkeleton)
{
    const USkeleton* AnimSkeleton = Anim ? Anim->GetSkeleton() : nullptr;
    if (!AnimSkeleton || !MeshSkeleton || AnimSkeleton == MeshSkeleton
        || MeshSkeleton->IsCompatibleForEditor(AnimSkeleton))
    {
        return;
    }
    AddIssue(Out, EZL_AuditSeverity::Error, Hero, Context,
        FString::Printf(TEXT("%s uses skeleton %s, the hero mesh uses %s (another hero's animation?)"),
            *Anim->GetName(), *AnimSkeleton->GetName(), *MeshSkeleton->GetName()), Anim);
}` },
      { type: 'p', text: 'The ability checks walk the class\'s properties by type, which is what makes them generic. Any `FScalableFloat` pointing at a missing row, and any editable bool with "Debug" in its name that\'s left on:' },
      { type: 'code', language: 'cpp', caption: 'ZL_HeroAudit.cpp · AuditAbility', code:
`// Scalable floats pointing at a curve table row that doesn't exist evaluate to 0.
for (TFieldIterator<FStructProperty> It(AbilityClass); It; ++It)
{
    if (It->Struct != FScalableFloat::StaticStruct()) continue;

    const FScalableFloat* Value = It->ContainerPtrToValuePtr<FScalableFloat>(CDO);
    if (Value->Curve.CurveTable && !Value->Curve.CurveTable->FindCurveUnchecked(Value->Curve.RowName))
    {
        AddIssue(Out, EZL_AuditSeverity::Error, Hero, Context,
            FString::Printf(TEXT("%s uses row '%s', which %s doesn't have: the value is 0"),
                *It->GetName(), *Value->Curve.RowName.ToString(), *Value->Curve.CurveTable->GetName()), Asset);
    }
}

// Debug drawing left on: any editable bool with "Debug" in its name.
for (TFieldIterator<FBoolProperty> It(AbilityClass); It; ++It)
{
    if (It->HasAnyPropertyFlags(CPF_Edit) && It->GetName().Contains(TEXT("Debug"))
        && It->GetPropertyValue_InContainer(CDO))
    {
        AddIssue(Out, EZL_AuditSeverity::Warning, Hero, Context,
            FString::Printf(TEXT("%s is on"), *It->GetName()), Asset);
    }
}` },
      { type: 'p', text: 'The project-wide leak scan reads only the Asset Registry\'s cached dependency data, so it covers thousands of packages in seconds without loading anything:' },
      { type: 'code', language: 'cpp', caption: 'ZL_HeroAudit.cpp · AuditProject', code:
`IAssetRegistry& Registry = FModuleManager::LoadModuleChecked<FAssetRegistryModule>(TEXT("AssetRegistry")).Get();
TArray<FAssetData> Assets;
Registry.GetAssetsByPath(TEXT("/Game"), Assets, true);

TSet<FName> Checked;
for (const FAssetData& Asset : Assets)
{
    const FString Package = Asset.PackageName.ToString();
    if (Package.StartsWith(DevelopersContentPath)) continue;   // dev folders may reference anything

    bool bAlreadyChecked = false;
    Checked.Add(Asset.PackageName, &bAlreadyChecked);
    if (bAlreadyChecked) continue;

    TArray<FName> Dependencies;
    Registry.GetDependencies(Asset.PackageName, Dependencies);
    for (const FName& Dependency : Dependencies)
    {
        if (Dependency.ToString().StartsWith(DevelopersContentPath))
        {
            AddIssue(Issues, EZL_AuditSeverity::Warning, FString(), Asset.AssetName.ToString(),
                FString::Printf(TEXT("Shipping content references Developers asset %s"), *Dependency.ToString()), nullptr);
            Issues.Last().Asset = Asset.GetSoftObjectPath();
        }
    }
}` },

      { type: 'h', text: 'Curve tables: moving magic numbers into data' },
      { type: 'p', text: 'Abilities in ZeroLock level from 0 to 3, and every per-level number should come from the hero\'s curve table. The Curve Table page shows the grid, which ability values read from which row, and flags constants and missing rows. One button, **Move constant values into the table**, creates a row for every hard-coded number and rewires the ability to read `1 × row`:' },
      { type: 'code', language: 'cpp', caption: 'ZL_HeroAudit.cpp · LinkHeroValuesToTable', code:
`FScalableFloat* Value = Property->ContainerPtrToValuePtr<FScalableFloat>(CDO);
CDO->Modify();
Value->Value = 1.f;                 // the multiplier
Value->Curve.CurveTable = Table;
Value->Curve.RowName = Row;         // e.g. HotelGuest_EntryDamage
MarkClassDefaultsEdited(CDO);` },
      { type: 'p', text: 'Runtime code calling `GetValueAtLevel` doesn\'t change at all. The Doorman\'s 14 values moved into `C_Doorman` in one click, ready for upgrade scaling.' },
      { type: 'p', text: 'Every table edit is wrapped so it supports undo, redraws an open curve table editor, and marks the package dirty. That last step fixed a real bug: tables edited through automation tools weren\'t marked dirty, so Save silently skipped them.' },
      { type: 'code', language: 'cpp', caption: 'ZL_HeroAudit.cpp · BroadcastTableChange', code:
`void BroadcastTableChange(UCurveTable* Table, bool bPost)
{
    if (bPost)
    {
        FCurveTableEditorUtils::BroadcastPostChange(Table, FCurveTableEditorUtils::ECurveTableChangeInfo::RowList);
        Table->MarkPackageDirty();
    }
    else
    {
        Table->Modify();   // undo
        FCurveTableEditorUtils::BroadcastPreChange(Table, FCurveTableEditorUtils::ECurveTableChangeInfo::RowList);
    }
}

// Works for both "simple" and "rich" curve tables through FRealCurve.
FRealCurve* Curve = Table->GetCurveTableMode() == ECurveTableMode::RichCurves
    ? static_cast<FRealCurve*>(&Table->AddRichCurve(Row))
    : static_cast<FRealCurve*>(&Table->AddSimpleCurve(Row));
for (int32 Level = 0; Level < NumLevels; ++Level)
    Curve->UpdateOrAddKey(static_cast<float>(Level), Value);` },
      { type: 'p', text: 'The same logic is available as console commands for scripted fixes. They\'re thin wrappers over the audit library:' },
      { type: 'code', language: 'cpp', caption: 'HeroWorkbench/ZL_WorkbenchCommands.cpp', code:
`FAutoConsoleCommand CopyDefaultEffectCommand(
    TEXT("ZL.Workbench.CopyDefaultEffect"),
    TEXT("ZL.Workbench.CopyDefaultEffect <Hero|all>: give the hero its own copy of its DefaultGameplayEffect."),
    FConsoleCommandWithArgsDelegate::CreateLambda([](const TArray<FString>& Args)
    {
        for (const TSharedPtr<FZL_HeroEntry>& Hero : FindHeroes(Args.Num() > 0 ? Args[0] : FString(TEXT("all"))))
        {
            FString Error;
            const UClass* Effect = ZLHeroAudit::CopyDefaultEffectForHero(*Hero, Error);
            UE_LOG(LogTemp, Log, TEXT("[HeroWorkbench] %s: %s"), *Hero->Name,
                   Effect ? *Effect->GetPathName() : *Error);
        }
    }));` },

      { type: 'h', text: 'Slate details' },
      { type: 'list', items: [
        '**One row template for six tables.** `SZL_ColumnRow<T>` takes a per-list column callback, so each list\'s cell code lives in one function.',
        '**Lambda attributes over manual refresh.** Headers, summaries and button states use `_Lambda` bindings that Slate evaluates each paint.',
        '**Stock `IDetailsView` with filters.** Every property type edits exactly as it does elsewhere, with undo. Two extra rules: struct children follow their parent, and component properties are hidden so a projectile panel doesn\'t drag in its whole collision component.',
        '**Don\'t reset what didn\'t change.** `SetDetailsObject` only re-points a panel when the object actually changed; otherwise every edit collapsed the panel and reset scroll.',
      ]},
      { type: 'code', language: 'cpp', caption: 'SZL_HeroWorkbench.cpp · one row class for every list', code:
`/** Multi-column row whose cells come from a callback, so each list doesn't need its own row class. */
template <typename ItemType>
class SZL_ColumnRow : public SMultiColumnTableRow<TSharedPtr<ItemType>>
{
public:
    using FMakeColumn = TFunction<TSharedRef<SWidget>(const FName&, const TSharedPtr<ItemType>&)>;

    SLATE_BEGIN_ARGS(SZL_ColumnRow) {}
        SLATE_ARGUMENT(TSharedPtr<ItemType>, Item)
        SLATE_ARGUMENT(FMakeColumn, MakeColumn)
    SLATE_END_ARGS()

    void Construct(const FArguments& InArgs, const TSharedRef<STableViewBase>& Owner)
    {
        Item = InArgs._Item;
        MakeColumn = InArgs._MakeColumn;
        SMultiColumnTableRow<TSharedPtr<ItemType>>::Construct(
            typename SMultiColumnTableRow<TSharedPtr<ItemType>>::FArguments(), Owner);
    }

    virtual TSharedRef<SWidget> GenerateWidgetForColumn(const FName& Column) override
    {
        return SNew(SBox).Padding(FMargin(4.f, 2.f)).VAlign(VAlign_Center)[MakeColumn(Column, Item)];
    }

private:
    TSharedPtr<ItemType> Item;
    FMakeColumn MakeColumn;
};` },
      { type: 'p', text: 'Each page\'s details panel is the stock `IDetailsView` plus a filter. The weapon page, for example, only shows the fire ability\'s Weapon, Cooldown and Costs categories:' },
      { type: 'code', language: 'cpp', caption: 'SZL_HeroWorkbench.cpp · MakeDetails', code:
`FireDetails = MakeDetails([](const FProperty& Property)
{
    const FString Category = CategoryOf(Property);
    return Category.StartsWith(TEXT("Weapon")) || Category.StartsWith(TEXT("Cooldown"))
        || Category.StartsWith(TEXT("Costs"));
});

// Inside MakeDetails: children follow their parent, components are always hidden.
View->SetIsPropertyVisibleDelegate(FIsPropertyVisible::CreateLambda([Filter](const FPropertyAndParent& P)
{
    auto IsComponent = [](const FProperty* Property)
    {
        const FObjectPropertyBase* Object = CastField<FObjectPropertyBase>(Property);
        return Object && Object->PropertyClass && Object->PropertyClass->IsChildOf(UActorComponent::StaticClass());
    };
    if (IsComponent(&P.Property)) return false;
    for (const FProperty* Parent : P.ParentProperties)
        if (IsComponent(Parent)) return false;

    if (Filter(P.Property)) return true;
    for (const FProperty* Parent : P.ParentProperties)
        if (Parent && Filter(*Parent)) return true;
    return false;
}));` },
      { type: 'p', text: 'After any edit, `MarkClassDefaultsEdited` walks up to the CDO and its Blueprint so instances already placed in the open level pick up the new default:' },
      { type: 'code', language: 'cpp', caption: 'ZL_HeroAudit.cpp · MarkClassDefaultsEdited', code:
`void MarkClassDefaultsEdited(UObject* Object)
{
    if (!Object) return;
    Object->MarkPackageDirty();
    for (UObject* Outer = Object; Outer; Outer = Outer->GetOuter())
    {
        if (Outer->HasAnyFlags(RF_ClassDefaultObject))
        {
            if (UBlueprint* BP = GetBlueprint(Outer->GetClass()))
            {
                FBlueprintEditorUtils::PostEditChangeBlueprintActors(BP);
            }
            break;
        }
    }
}` },

      { type: 'h', text: 'What I took away' },
      { type: 'list', items: [
        '**Discovery beats configuration.** Reading slots, debug flags and tunables by reflection means the tool keeps up with the game without being edited.',
        '**Keep logic out of the widget.** The UI, console commands and CSV export all share one audit library.',
        '**Make every issue actionable.** An error is only useful if double-clicking it opens the asset you need to fix.',
      ]},
      { type: 'p', text: 'Next: running the project audit as an automation test so a bad hero setup fails the build instead of a playtest.' },
    ],
  }
