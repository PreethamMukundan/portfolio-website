// ZeroLock mechanic post. Block types: see src/components/ArticleBlocks.jsx

export default {
  id: 'ability-system',
  title: 'Gameplay Ability System Architecture for a Hero Shooter',
  subtitle: 'How ZeroLock structures GAS: the ASC on the pawn, slot-based granting, a family of base ability classes, cooldowns, charges and prediction.',
  description: 'The GAS foundation every ZeroLock hero is built on: ASC on the pawn, slot-based granting with input tags, reusable base ability classes, SetByCaller cooldowns, predicted charges and a server-only damage path.',
  featured: false,
  readTime: '10 min read',
  tags: ['Unreal Engine 5', 'C++', 'GAS', 'Multiplayer', 'Client Prediction', 'Architecture'],
  media: ['/assets/videos/ZeroLock/GASArchitecture.mp4'],
  blocks: [
    { type: 'p', text: 'Every hero in **ZeroLock** (primary fire, four abilities, melee, parry, reload, item actives and passives) runs on Unreal\'s **Gameplay Ability System**. With more than ten heroes, the goal was that a new ability should mostly be *choosing a base class and filling in data*, not writing networking code.' },

    { type: 'h', text: 'Where things live' },
    { type: 'table', headers: ['Piece', 'Where', 'Why'], rows: [
      ['Ability System Component', 'On the hero pawn (Mixed replication)', 'A hero swap or respawn gets a clean ASC; owner = avatar = pawn'],
      ['Attribute set', 'One `UBaseCharAttributeSet` on the pawn', 'Health, weapon/spirit/melee stats, stamina, souls, charges, item stats'],
      ['Inventory', 'Component on the pawn', 'Items apply effects to the same ASC'],
      ['Player state', 'Team and K/D/A only', 'Nothing gameplay-critical survives a hero swap by accident'],
    ]},
    { type: 'p', text: 'Ability actor info is initialised in `PossessedBy` on the server and `OnRep_PlayerState` on clients. The server then creates the HUD view model, applies the hero\'s default stats effect, and grants abilities.' },

    { type: 'h', text: 'Granting by slot' },
    { type: 'p', text: 'Each hero Blueprint has one property per slot. The server grants them in one place, passives and primary fire at level 1, the upgradeable slots at level 0:' },
    { type: 'code', language: 'cpp', caption: 'ZeroLockCharacter.cpp · GiveAbilities', code:
`void AZeroLockCharacter::GiveAbilities()
{
    InitInputTagsMap();
    if (!HasAuthority() || !AbilitySystemComp) return;

    for (TSubclassOf<UBaseGameplayAbility>& StartupAbility : DefaultAbilities)   // passives
    {
        DefaultAbilitiesHandles.Add(AbilitySystemComp->GiveAbility(FGameplayAbilitySpec(
            StartupAbility, 1, static_cast<int32>(StartupAbility.GetDefaultObject()->AbilityInputID), this)));
    }
    if (PrimaryFireAbility)
    {
        DefaultAbilitiesHandles.Add(AbilitySystemComp->GiveAbility(FGameplayAbilitySpec(
            PrimaryFireAbility, 1, static_cast<int32>(PrimaryFireAbility.GetDefaultObject()->AbilityInputID), this)));
    }

    GrantAbilityOfClassX(SecondryFireAbility, EGASAbilityInputID::Secondry_Attack, true);
    GrantAbilityOfClassX(AltFireAbility,      EGASAbilityInputID::AltFire);
    GrantAbilityOfClassX(Ability_1,           EGASAbilityInputID::Ability_1, true);
    GrantAbilityOfClassX(Ability_2,           EGASAbilityInputID::Ability_2, true);
    GrantAbilityOfClassX(UltimateAbility,     EGASAbilityInputID::Ultimate, true);
    GrantAbilityOfClassX(ReloadAbility,       EGASAbilityInputID::Reload);
    GrantAbilityOfClassX(HeavyMeleeAbility,   EGASAbilityInputID::Melee);
    GrantAbilityOfClassX(LightMeleeAbility,   EGASAbilityInputID::LightMelee);
    GrantAbilityOfClassX(ParryAbility,        EGASAbilityInputID::Parry);
}` },
    { type: 'p', text: '`GrantAbilityOfClassX` adds the slot\'s input tag (for example `Zerolock.InputBindTags.Ability1`) to the spec\'s dynamic source tags. That one tag is how the HUD finds the right icon and how cooldowns are matched, so neither needs a hard-coded list of abilities.' },

    { type: 'h', text: 'A family of base abilities' },
    { type: 'p', text: 'Most hero abilities are one of a handful of shapes. Each shape is a C++ base class that handles commit, targeting, networking and cleanup, and exposes a few overridable hooks:' },
    { type: 'table', headers: ['Base class', 'Use it for'], rows: [
      ['UBaseGameplayAbility', 'Root of everything: cooldowns, charges, UI data, stun and channel rules, aim helpers'],
      ['UZL_BasePlayAnimation_AndDo', 'Commit → montage → anim-notify event (most hero abilities)'],
      ['UBase_GA_TargetActors', 'A reticle with Instant, Quick or Confirm targeting'],
      ['UZL_BaseSurfaceTargetAbility', 'Pick a spot on the ground or a wall, with a placement preview'],
      ['UZL_BaseConeTargetAbility', 'Pick one hero in a cone; optional ally or self-cast'],
      ['UZL_BaseDashAbility', 'Dash through enemies, hitting each once (server-side sweeps)'],
      ['UZL_BaseProjectileThrowAbility', 'Server-spawned projectile, wait for hit or miss'],
      ['UBasePassive_GameplayAbility', 'Auto-activating passive that reacts to hit events'],
    ]},
    { type: 'p', text: 'A new ability is then: pick a base, override one or two hooks, make a Blueprint child, and fill in cooldown, icon, name, montage and curve-table values.' },

    { type: 'h', text: 'Cooldowns from one effect' },
    { type: 'p', text: 'There\'s one cooldown gameplay effect for the whole game. Each ability adds its own cooldown tags to the spec and passes the duration through **SetByCaller**, so cooldown reduction and per-level values are computed in code instead of needing an effect asset per ability:' },
    { type: 'code', language: 'cpp', caption: 'GAS/BaseGameplayAbility.cpp · ApplyCooldown', code:
`void UBaseGameplayAbility::ApplyCooldown(const FGameplayAbilitySpecHandle Handle,
    const FGameplayAbilityActorInfo* ActorInfo, const FGameplayAbilityActivationInfo ActivationInfo) const
{
    // Cheat: no cooldowns.
    if (ActorInfo->AbilitySystemComponent->HasMatchingGameplayTag(ZerolockGameplayTagsForBinding::TAG_CHEAT_NO_COOLDOWNS))
    {
        return;
    }

    UGameplayEffect* CooldownGE = GetCooldownGameplayEffect();
    if (!CooldownGE) return;

    // Charged abilities: the GE is only the short lockout between uses; the charge recharge is separate.
    float CooldownTime = bIsChargedAbility ? TimeBetweenCharges : GetCoolDownTime();
    if (bIsChargedAbility)
    {
        const float Reduction = ActorInfo->AbilitySystemComponent->GetNumericAttribute(
            UBaseCharAttributeSet::GetChargeCooldownReductionAttribute());
        CooldownTime *= FMath::Clamp(1.f - Reduction / 100.f, 0.f, 1.f);
        // A 0 duration GE is instant, and the client's predicted copy would never expire.
        if (CooldownTime <= 0.f) return;
    }

    FGameplayEffectSpecHandle Spec = MakeOutgoingGameplayEffectSpec(CooldownGE->GetClass(), GetAbilityLevel());
    Spec.Data->DynamicGrantedTags.AppendTags(CooldownTags);
    Spec.Data->SetSetByCallerMagnitude(ZerolockGameplayTagsForBinding::TAG_SETBYCALLER_COOLDOWN_DURATION, CooldownTime);
    ApplyGameplayEffectSpecToOwner(Handle, ActorInfo, ActivationInfo, Spec);
}` },

    { type: 'h', text: 'Charges that recharge one at a time' },
    { type: 'p', text: 'Charged abilities (several uses, each recharging) store their count in a per-slot attribute. Using one is the ability\'s **cost**: the server takes a charge and, if no recharge is running, starts one. When the recharge effect expires, a charge comes back and the next recharge starts, until the slot is full. The recharge length is read fresh each time, so an upgrade or new cooldown item affects the very next charge:' },
    { type: 'code', language: 'cpp', caption: 'GAS/BaseCharAbilitySystemComponent.cpp', code:
`void UBaseCharAbilitySystemComponent::ConsumeAbilityCharge(UBaseGameplayAbility* Ability,
    const FGameplayAttribute& ChargeAttr, const FGameplayAttribute& MaxChargeAttr, FGameplayTag RechargeTag)
{
    if (!GetOwner()->HasAuthority() || !Ability || !ChargeAttr.IsValid() || !RechargeTag.IsValid()) return;

    ApplyModToAttribute(ChargeAttr, EGameplayModOp::Additive, -1.f);

    FZLChargeRecharge& Recharge = ChargeRecharges.FindOrAdd(RechargeTag);
    Recharge.Ability = Ability;
    Recharge.ChargeAttr = ChargeAttr;
    Recharge.MaxChargeAttr = MaxChargeAttr;

    // Already recharging: the running timer picks this charge up when it finishes.
    if (!GetActiveGameplayEffect(Recharge.Handle))
    {
        StartChargeRecharge(RechargeTag);
    }
}

void UBaseCharAbilitySystemComponent::StartChargeRecharge(FGameplayTag RechargeTag)
{
    FZLChargeRecharge* Recharge = ChargeRecharges.Find(RechargeTag);
    UBaseGameplayAbility* Ability = Recharge ? Recharge->Ability.Get() : nullptr;
    if (!Ability) return;

    // Read each time, so cooldown reduction and ability level changes apply to the next charge.
    const float Duration = Ability->GetCoolDownTime();
    if (Duration <= 0.f)
    {
        SetNumericAttributeBase(Recharge->ChargeAttr, GetNumericAttribute(Recharge->MaxChargeAttr));
        return;
    }
    // ...apply the recharge GE with RechargeTag; on expiry: +1 charge, then StartChargeRecharge again if not full
}` },

    { type: 'h', text: 'Prediction rules' },
    { type: 'list', items: [
      '**Hero abilities are LocalPredicted.** The player sees the cast immediately; the server confirms.',
      '**Passives and self-buffs are ServerOnly.** Nothing to predict.',
      '**Damage, healing and souls are always server-only,** through helper functions on the ASC (see the Damage Calculation post).',
      '**Moving heroes goes through Mover\'s latched requests,** so ability movement is predicted with the input stream (see the Mover post).',
      '**Ability ends are careful about who replicates them.** For montage-driven abilities, the predicting client reaches the anim notify first; if its end replicated, it cancelled the server\'s instance before damage was applied. So every end path also runs on the server, and only real cancels replicate.',
    ]},

    { type: 'h', text: 'Status rules in one place' },
    { type: 'p', text: '`CanActivateAbility` on the base class enforces the game\'s status rules for every ability at once: stunned heroes can\'t cast, channeling blocks everything except event-triggered reactions, movement abilities are blocked by a specific status, silence blocks the four ability slots, disarm blocks primary fire. Event-triggered abilities (knockbacks, pulls applied *to* a victim) still run, so crowd control can\'t prevent being crowd-controlled.' },

    { type: 'h', text: 'Recipe for a new ability' },
    { type: 'steps', items: [
      { title: 'Pick a base', text: 'Montage + notify, reticle, surface pick, cone pick, dash, projectile, or plain `UBaseGameplayAbility`.' },
      { title: 'Write the C++ class', text: 'Tunables as `FScalableFloat` (per level, from the hero\'s curve table).' },
      { title: 'Do effects on the server', text: 'Damage via `ApplySpiritDamage(Target, Damage, this)`, movement via `SendVictimMoveEvent` or Mover requests, status bars via `SendStatusTimer`.' },
      { title: 'Add a cooldown tag', text: '`ZerolockAbilities.Cooldown.<Name>`.' },
      { title: 'Make the Blueprint child', text: 'Cooldown tags and duration, slot, name, icon, descriptions, montage, charges.' },
      { title: 'Assign it on the hero', text: 'Drop it in `Ability_1`, `Ability_2`, `UltimateAbility`… The HUD, upgrades, cooldowns and telemetry pick it up automatically.' },
    ]},
  ],
}
