// ZeroLock mechanic post. Block types: see src/components/ArticleBlocks.jsx

export default {
  id: 'damage-calculation',
  title: 'Damage Calculation With GAS Execution Calculations',
  subtitle: 'One server-only path for weapon, spirit and melee damage: SetByCaller specs, attribute captures, resistances, lifesteal, barrier and hit events.',
  description: 'How damage works in ZeroLock: ASC helpers apply a SetByCaller spec, an execution calculation captures source and target stats for mitigation and lifesteal, and the attribute set applies barrier, team checks and death.',
  featured: false,
  readTime: '8 min read',
  tags: ['Unreal Engine 5', 'C++', 'GAS', 'Execution Calculations', 'Multiplayer'],
  media: ['/assets/videos/ZeroLock/DamageCalcvideo.mp4'],
  blocks: [
    { type: 'p', text: 'Damage in **ZeroLock** has three types (weapon, spirit and melee), each with its own damage bonuses, flat bonuses, resistances, resistance reduction and lifesteal, plus universal bonuses on top. Items change all of these constantly. The damage code has to read the attacker\'s and defender\'s stats **at the moment of the hit** and stay in one predictable place.' },

    { type: 'h', text: 'The pipeline' },
    { type: 'steps', items: [
      { title: 'A server caller asks the ASC', text: '`SourceASC->ApplyWeaponDamage(TargetASC, Value, this)`, or the Spirit / Melee version, from an ability or projectile.' },
      { title: 'The ASC builds a spec', text: 'One generic gameplay effect per damage type; the base damage goes in as SetByCaller.' },
      { title: 'An execution calculation runs', text: 'Captures source and target attributes, computes mitigated damage and lifesteal, writes it to the target\'s `Damage` meta attribute.' },
      { title: 'The attribute set applies it', text: 'Team check, barrier, health, damage numbers, assists and death in `PostGameplayEffectExecute`.' },
      { title: 'Events go out', text: '`Event.WeaponHit` to the attacker, `Event.WeaponRecieved` to the victim, so passives and items react.' },
    ]},

    { type: 'h', text: 'Attributes' },
    { type: 'p', text: 'Every stat is a replicated attribute on the single attribute set. Percent stats are whole numbers (20 = 20%):' },
    { type: 'code', language: 'cpp', caption: 'Public/GAS/BaseCharAttributeSet.h (excerpt)', code:
`UPROPERTY(BlueprintReadOnly, Category = "Weapon Attribute Set", ReplicatedUsing = OnRep_WeaponResistance)
FGameplayAttributeData WeaponResistance;
ATTRIBUTE_ACCESSORS(UBaseCharAttributeSet, WeaponResistance)

// Weapon: WeaponDamage %, FlatWeapon, WeaponResistance, WeaponResistanceReduction, WeaponLifeSteal
// Spirit: SpiritDamage %, FlatSpirit, SpiritResistance, SpiritResistanceReduction, SpiritLifeSteal
// Melee:  MeleeDamage %, MeleeResistance, MeleeResistanceReduction, MeleeLifeSteal
// Misc:   UniversalDamage %, CombatBarrier, HealingBonus, HealingReduction

// Meta attribute: not replicated, only carries a hit from the calculation to PostGameplayEffectExecute.
UPROPERTY(BlueprintReadOnly, Category = "Health Attribute Set", meta = (HideFromLevelInfos))
FGameplayAttributeData Damage;
ATTRIBUTE_ACCESSORS(UBaseCharAttributeSet, Damage)` },

    { type: 'h', text: 'One helper per damage type' },
    { type: 'p', text: 'Instead of a gameplay effect per weapon or ability, the ASC has a helper per damage type. It checks invulnerability and authority, lets item procs scale the hit, applies one generic effect with the value as SetByCaller, then sends hit events both ways:' },
    { type: 'code', language: 'cpp', caption: 'GAS/BaseCharAbilitySystemComponent.cpp · ApplyWeaponDamage', code:
`void UBaseCharAbilitySystemComponent::ApplyWeaponDamage(UAbilitySystemComponent* TargetASC, float DamageValue,
                                                       const UObject* DamageSource)
{
    if (!TargetASC || !GE_WeaponClass) return;
    if (IsUntouchable(TargetASC)) return;
    if (!GetOwner()->HasAuthority()) return;
    if (TargetASC->HasMatchingGameplayTag(ZerolockGameplayTagsForBinding::TAG_STATUS_BULLET_IMMUNE)) return;

    // Items like "bonus damage at long range" scale the hit before it's applied.
    DamageValue = ScaleDamageForProcs(EZL_ProcTrigger::BulletHit, TargetASC, DamageValue);
    LastDamageDealt = 0.f;

    FGameplayEffectContextHandle Context = MakeEffectContext();
    Context.AddSourceObject(GetAvatarActor());
    FGameplayEffectSpecHandle Spec = MakeOutgoingSpec(GE_WeaponClass, 1.f, Context);
    if (!Spec.IsValid()) return;

    Spec.Data->SetSetByCallerMagnitude(FGameplayTag::RequestGameplayTag("Zerolock.DamageCalc.Weapon"), DamageValue);
    ApplyGameplayEffectSpecToTarget(*Spec.Data.Get(), TargetASC);

    // LastDamageDealt was set by the attribute set: what the hit really did after resistances.
    const float DamageDealt = LastDamageDealt;
    SendGameplayEventToSelf(FGameplayTag::RequestGameplayTag("Event.WeaponHit"), TargetASC, DamageDealt);
    SendGameplayEventToTarget(FGameplayTag::RequestGameplayTag("Event.WeaponRecieved"), TargetASC);
    FinishHit(EZL_ProcTrigger::BulletHit, EZL_ProcTrigger::BulletTaken, TargetASC, DamageDealt, DamageSource);
}` },

    { type: 'h', text: 'Capturing attributes' },
    { type: 'p', text: 'The execution calculation declares which attributes it reads and from whom. Attacker stats are captured from the **Source**, defensive stats from the **Target**. Snapshotted source attributes are locked in when the spec is created, so a projectile in flight keeps the stats it was fired with:' },
    { type: 'code', language: 'cpp', caption: 'GAS/Calculations/Calc_WeaponDamage.cpp', code:
`struct Zero_WeaponDamageStatics
{
    DECLARE_ATTRIBUTE_CAPTUREDEF(WeaponDamage);
    DECLARE_ATTRIBUTE_CAPTUREDEF(WeaponResistance);
    DECLARE_ATTRIBUTE_CAPTUREDEF(WeaponResistanceReduction);
    DECLARE_ATTRIBUTE_CAPTUREDEF(FlatWeapon);
    DECLARE_ATTRIBUTE_CAPTUREDEF(WeaponLifeSteal);
    DECLARE_ATTRIBUTE_CAPTUREDEF(UniversalDamage);
    DECLARE_ATTRIBUTE_CAPTUREDEF(Damage);

    Zero_WeaponDamageStatics()
    {
        DEFINE_ATTRIBUTE_CAPTUREDEF(UBaseCharAttributeSet, WeaponDamage,    Source, true);
        DEFINE_ATTRIBUTE_CAPTUREDEF(UBaseCharAttributeSet, Damage,          Source, true);
        DEFINE_ATTRIBUTE_CAPTUREDEF(UBaseCharAttributeSet, FlatWeapon,      Source, true);
        DEFINE_ATTRIBUTE_CAPTUREDEF(UBaseCharAttributeSet, WeaponLifeSteal, Source, false);
        DEFINE_ATTRIBUTE_CAPTUREDEF(UBaseCharAttributeSet, UniversalDamage, Source, true);
        DEFINE_ATTRIBUTE_CAPTUREDEF(UBaseCharAttributeSet, WeaponResistanceReduction, Target, false);
        DEFINE_ATTRIBUTE_CAPTUREDEF(UBaseCharAttributeSet, WeaponResistance,          Target, false);
    }
};

static const Zero_WeaponDamageStatics& WeaponDamageStatics()
{
    static Zero_WeaponDamageStatics Statics;
    return Statics;
}` },

    { type: 'h', text: 'The formula' },
    { type: 'callout', title: 'Weapon damage', text: '`base = Damage + FlatWeapon` → `unmitigated = base × (1 + WeaponDamage/100) × (1 + UniversalDamage/100)` → `mitigated = unmitigated × (1 − (WeaponResistance − WeaponResistanceReduction)/100)`. Spirit uses the spirit stats; melee also gets half of the weapon damage bonus.' },
    { type: 'code', language: 'cpp', caption: 'Calc_WeaponDamage.cpp · Execute_Implementation (simplified)', code:
`void UCalc_WeaponDamage::Execute_Implementation(const FGameplayEffectCustomExecutionParameters& ExecutionParams,
                                                FGameplayEffectCustomExecutionOutput& OutExecutionOutput) const
{
    const FGameplayEffectSpec& Spec = ExecutionParams.GetOwningSpec();
    FAggregatorEvaluateParameters EvalParams;
    EvalParams.SourceTags = Spec.CapturedSourceTags.GetAggregatedTags();
    EvalParams.TargetTags = Spec.CapturedTargetTags.GetAggregatedTags();

    auto Capture = [&](const FGameplayEffectAttributeCaptureDefinition& Def)
    {
        float Value = 0.f;
        ExecutionParams.AttemptCalculateCapturedAttributeMagnitude(Def, EvalParams, Value);
        return FMath::Max(Value, 0.f);
    };

    const float Damage          = Capture(WeaponDamageStatics().DamageDef);
    const float FlatWeapon      = Capture(WeaponDamageStatics().FlatWeaponDef);
    const float WeaponDamage    = Capture(WeaponDamageStatics().WeaponDamageDef);
    const float UniversalDamage = Capture(WeaponDamageStatics().UniversalDamageDef);
    const float Resistance      = Capture(WeaponDamageStatics().WeaponResistanceDef);
    const float ResistReduction = Capture(WeaponDamageStatics().WeaponResistanceReductionDef);
    const float LifeSteal       = Capture(WeaponDamageStatics().WeaponLifeStealDef);

    const float Base = Damage + FlatWeapon;
    float Unmitigated = Base + Base * WeaponDamage / 100.f;
    Unmitigated *= 1.f + UniversalDamage / 100.f;

    const float Mitigated = Unmitigated * (1.f - (Resistance - ResistReduction) / 100.f);

    // Tag the hit so damage numbers can be coloured by type.
    ExecutionParams.GetOwningSpecForPreExecuteMod()->AddDynamicAssetTag(FGameplayTag::RequestGameplayTag("Damage.Tag.Weapon"));

    if (Mitigated >= 0.f)
    {
        if (auto* SourceASC = Cast<UBaseCharAbilitySystemComponent>(ExecutionParams.GetSourceAbilitySystemComponent()))
        {
            SourceASC->ApplyHeal(SourceASC, Mitigated * (LifeSteal / 100.f));   // lifesteal
        }
        // Into the target's Damage meta attribute; the attribute set takes it from there.
        OutExecutionOutput.AddOutputModifier(FGameplayModifierEvaluatedData(
            WeaponDamageStatics().DamageProperty, EGameplayModOp::Additive, Mitigated));
    }
}` },

    { type: 'h', text: 'Applying it: barrier, team check, death' },
    { type: 'p', text: 'The attribute set is the last step. It reads and clears the meta attribute, ignores friendly fire, marks both heroes as in combat, records what the hit really did (for item procs and telemetry), shows the damage number on the attacker\'s screen, lets the combat barrier absorb first, then lowers health:' },
    { type: 'code', language: 'cpp', caption: 'GAS/BaseCharAttributeSet.cpp · PostGameplayEffectExecute (excerpt)', code:
`if (Data.EvaluatedData.Attribute == GetDamageAttribute())
{
    AZero_BasePlayerState* TargetPS = TargetCharacter->GetPlayerState<AZero_BasePlayerState>();
    AZero_BasePlayerState* SourcePS = SourceCharacter->GetPlayerState<AZero_BasePlayerState>();
    if (TargetPS && SourcePS && TargetPS->TeamID != SourcePS->TeamID)
    {
        float LocalDamageDone = GetDamage();
        SetDamage(0.f);

        TargetCharacter->GetMyAbilitySystemComp()->MarkInCombat();
        SourceCharacter->GetMyAbilitySystemComp()->MarkInCombat();
        SourceCharacter->GetMyAbilitySystemComp()->LastDamageDealt = LocalDamageDone;

        // Non-lethal damage can take the target down to 1 health, never kill it.
        if (SpecAssetTags.HasTag(ZerolockGameplayTagsForBinding::TAG_DAMAGE_NONLETHAL))
        {
            LocalDamageDone = FMath::Min(LocalDamageDone, FMath::Max(GetCurrentHealth() - 1.f, 0.f));
        }

        if (LocalDamageDone > 0.f && TargetCharacter->IsAlive())
        {
            if (auto* PC = Cast<AZero_BasePlayerController>(SourceCharacter->GetController()))
            {
                PC->ShowDamageNumber(LocalDamageDone, TargetCharacter, Data.EffectSpec.GetDynamicAssetTags());
            }

            // Combat barrier soaks the hit first, unless the attacker ignores barriers.
            const float Absorbed = bIgnoreBarrier ? 0.f : FMath::Min(GetCombatBarrier(), LocalDamageDone);
            if (Absorbed > 0.f)
            {
                SetCombatBarrier(GetCombatBarrier() - Absorbed);
            }

            const float OldHealth = GetCurrentHealth();
            SetCurrentHealth(FMath::Clamp(OldHealth - (LocalDamageDone - Absorbed), 0.f, GetMaximumHealth()));

            TargetCharacter->AddLastHit(SourceCharacter);   // assists
            RecordDamageTelemetry(Data, Source, SourceCharacter, TargetCharacter,
                                  OldHealth - GetCurrentHealth(), !TargetCharacter->IsAlive());
            if (!TargetCharacter->IsAlive())
            {
                TargetCharacter->HandleDeath();
            }
        }
    }
}` },

    { type: 'h', text: 'Why it\'s built this way' },
    { type: 'list', items: [
      '**One generic effect per damage type.** No gameplay effect asset per weapon or ability; the value travels as SetByCaller.',
      '**Stats are read at hit time.** Execution calculations capture the latest attacker and defender stats, so item changes apply immediately.',
      '**Everything is server-authoritative.** Clients predict visuals; only the server applies damage.',
      '**Hit events make the system extensible.** Passives and items listen for `Event.WeaponHit`/`Event.SpiritHit` instead of being wired into the damage code.',
    ]},
  ],
}
