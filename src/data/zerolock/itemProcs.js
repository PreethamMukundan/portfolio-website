// ZeroLock mechanic post. Block types: see src/components/ArticleBlocks.jsx

export default {
  id: 'item-procs-actives',
  title: 'Item Procs and Active Items as Pure Data',
  subtitle: 'Over a hundred item effects with no per-item abilities or gameplay effects: one proc component for passives, three generic abilities for actives.',
  description: 'How ZeroLock runs item passives and actives without per-item Blueprints: procs are trigger/condition/action structs evaluated by one server component, and actives pick one of three generic GAS abilities.',
  featured: false,
  readTime: '9 min read',
  tags: ['Unreal Engine 5', 'C++', 'GAS', 'Data-Driven Design', 'Items'],
  media: ['/assets/videos/ZeroLock/ItemProcs.mp4'],
  blocks: [
    { type: 'p', text: 'The Item Data post covered how items are **generated** and how their stats apply. Stats are the easy part. The interesting items *do* something: "bonus damage at long range", "slow the target after three hits", "heal when you\'re below 40% health", "press Z to drop a barrier on an ally".' },
    { type: 'p', text: 'Writing a gameplay ability or effect Blueprint for each of those would mean a hundred one-off assets. Instead, every passive is a **proc**, a small struct of trigger, conditions and actions, and every active item uses one of **three generic abilities**. Both read everything from the item\'s data asset.' },

    { type: 'h', text: 'A proc is a struct' },
    { type: 'table', headers: ['Part', 'Fields'], rows: [
      ['Trigger', 'Bullet / spirit / melee hit, damage taken, parry, ability cast, ultimate cast, periodic, while (a condition holds), aura'],
      ['Conditions', '`Cooldown`, `Chance`, `MinDamage` (alone or over a `DamageWindow`), `BuildUpHits` per target, own `HealthAbove` / `HealthBelow`, `TargetHealthAbove`, `MinRange` / `MaxRange`'],
      ['Actions', '`BonusDamagePercent`, extra spirit damage, % of target health, heal, barrier, stats on self or target for a `Duration` with `MaxStacks`, damage over time, a status (stun, silence, slow…), area of effect with `Radius` and `MaxTargets`, cleanse'],
    ]},
    { type: 'p', text: '"Slow the target after three hits" is just `Trigger = BulletHit`, `BuildUpHits = 3`, `TargetStats = [MoveSlowPercent -25]`, `Duration = 2`. The importer writes these structs; nothing else is needed.' },

    { type: 'h', text: 'One component runs them all' },
    { type: 'p', text: '`UZL_ItemProcComponent` lives on every hero, server only. Buying an item adds its procs to a running list; selling removes them. The damage code calls into it at two moments: **before** a hit (to scale it) and **after** a hit landed (to fire procs).' },
    { type: 'code', language: 'cpp', caption: 'Items/ZL_ItemProcComponent.cpp · GetDamageScale', code:
`// Called by Apply*Damage before the hit: "+X% damage when..." procs just scale it.
float UZL_ItemProcComponent::GetDamageScale(EZL_ProcTrigger Trigger, AZeroLockCharacter* Target)
{
    float Bonus = 0.f;
    if (!bFiring)
    {
        for (FRunningProc& Proc : Running)
        {
            if (Proc.Proc->Trigger == Trigger && Proc.Proc->BonusDamagePercent != 0.f
                && PassesConditions(Proc, Target, 0.f, false))
            {
                Bonus += Proc.Proc->BonusDamagePercent;
                Proc.ReadyTime = GetTime() + Proc.Proc->Cooldown;
            }
        }
    }
    return 1.f + Bonus / 100.f;
}` },
    { type: 'code', language: 'cpp', caption: 'ZL_ItemProcComponent.cpp · NotifyEvent / Fire', code:
`// Called after a hit landed, with what it actually did after resistances.
void UZL_ItemProcComponent::NotifyEvent(EZL_ProcTrigger Trigger, AZeroLockCharacter* Other, float Damage, int32 ImbueInput)
{
    const AZeroLockCharacter* Hero = GetHero();
    if (bFiring || !Hero || Hero->bIsDead) return;

    const UZero_Item_Inventory_Component* Inventory = Hero->GetInventoryComponent();
    for (FRunningProc& Proc : Running)
    {
        // Imbued procs only react to their own item's ability.
        if (ImbueInput != 0 && (!Inventory || Inventory->GetImbueInput(Proc.Item) != ImbueInput)) continue;

        if (Proc.Proc->Trigger == Trigger && Proc.Proc->BonusDamagePercent == 0.f
            && PassesConditions(Proc, Other, Damage, true))
        {
            Fire(Proc, Other, Damage);
        }
    }
}

void UZL_ItemProcComponent::Fire(FRunningProc& Proc, AZeroLockCharacter* Other, float Damage)
{
    // A proc's own damage must not trigger more procs (no infinite chains).
    TGuardValue<bool> FiringGuard(bFiring, true);

    const FZL_ItemProc& Data = *Proc.Proc;
    AZeroLockCharacter* Hero = GetHero();
    Proc.ReadyTime = GetTime() + Data.Cooldown;

    TArray<AZeroLockCharacter*> Targets;
    if (Other && !Data.bSkipHitTarget) Targets.Add(Other);
    if (Data.Radius > 0.f)
    {
        const FVector Center = Other ? Other->GetActorLocation() : Hero->GetActorLocation();
        Targets.Append(FindHeroes(Hero, Center, Data.Radius, Data.AreaTeam, Other, Data.MaxTargets));
    }

    for (AZeroLockCharacter* Target : Targets) ApplyToTarget(Proc, Target, Damage);
    ApplyToSelf(Proc, Damage);
}` },
    { type: 'p', text: 'Two details matter. The damage passed in is what the hit **really did** after resistances, set by the attribute set, so friendly or blocked hits never fire procs. And `bFiring` stops a proc\'s own damage from triggering other procs, while the *target\'s* "damage taken" procs still run.' },

    { type: 'h', text: 'Conditions, in one function' },
    { type: 'code', language: 'cpp', caption: 'ZL_ItemProcComponent.cpp · PassesConditions', code:
`bool UZL_ItemProcComponent::PassesConditions(FRunningProc& Proc, AZeroLockCharacter* Other, float Damage, bool bCountHit)
{
    const FZL_ItemProc& Data = *Proc.Proc;
    const AZeroLockCharacter* Hero = GetHero();
    if (GetTime() < Proc.ReadyTime) return false;   // cooldown

    const float Health = GetHealthPercent(Hero);
    if ((Data.HealthAbove > 0.f && Health <= Data.HealthAbove) || (Data.HealthBelow > 0.f && Health >= Data.HealthBelow))
    {
        return false;
    }
    if (Other)
    {
        if (Data.TargetHealthAbove > 0.f && GetHealthPercent(Other) <= Data.TargetHealthAbove) return false;

        const float Distance = FVector::Dist(Hero->GetActorLocation(), Other->GetActorLocation());
        if ((Data.MinRange > 0.f && Distance < Data.MinRange) || (Data.MaxRange > 0.f && Distance > Data.MaxRange))
        {
            return false;
        }
    }

    if (bCountHit)
    {
        // "Deal X damage within Y seconds": keep a rolling log.
        if (Data.DamageWindow > 0.f)
        {
            const double Oldest = GetTime() - Data.DamageWindow;
            Proc.DamageLog.RemoveAll([Oldest](const FDamageEntry& Entry) { return Entry.Time < Oldest; });
            Proc.DamageLog.Add({ GetTime(), Damage });

            float Total = 0.f;
            for (const FDamageEntry& Entry : Proc.DamageLog) Total += Entry.Damage;
            if (Total < Data.MinDamage) return false;
            Proc.DamageLog.Reset();
        }
        else if (Damage < Data.MinDamage)
        {
            return false;
        }

        // "Every Nth hit on the same target".
        if (Data.BuildUpHits > 1 && Other)
        {
            FTargetState& State = Proc.Targets.FindOrAdd(TWeakObjectPtr<UAbilitySystemComponent>(Other->GetMyAbilitySystemComp()));
            if (++State.BuildUp < Data.BuildUpHits) return false;
            State.BuildUp = 0;
        }
    }

    return Data.Chance <= 0.f || FMath::FRand() * 100.f < Data.Chance;
}` },
    { type: 'p', text: 'Time-based triggers (periodic, "while below 50% health", auras around the hero) and damage over time all run on one 0.25 s timer in the same component. "While" procs hold an infinite stats effect and remove it the moment the condition stops being true.' },

    { type: 'h', text: 'Active items: three generic abilities' },
    { type: 'p', text: 'An active item takes one of four item keys. When you buy it, the inventory grants **one of three abilities** depending on how the item is cast, with the item asset as the spec\'s **source object**:' },
    { type: 'code', language: 'cpp', caption: 'Items/ZL_GA_ActiveItem.cpp', code:
`TSubclassOf<UBaseGameplayAbility> ZLActiveItem::GetAbilityClass(EZL_ActiveItemTarget Target)
{
    switch (Target)
    {
    case EZL_ActiveItemTarget::Self:   return UZL_GA_ActiveItem_Self::StaticClass();     // instant
    case EZL_ActiveItemTarget::Ally:
    case EZL_ActiveItemTarget::Enemy:  return UZL_GA_ActiveItem_Target::StaticClass();   // pick a hero in a cone
    case EZL_ActiveItemTarget::Ground: return UZL_GA_ActiveItem_Ground::StaticClass();   // pick a spot
    default:                           return nullptr;
    }
}

// Each instance configures itself from the item when it's granted.
const UZero_Item_data* ZLActiveItem::SetUpAbility(UBaseGameplayAbility& Ability, const FGameplayAbilitySpec& Spec)
{
    const UZero_Item_data* Item = Cast<UZero_Item_data>(Spec.SourceObject.Get());
    if (Item)
    {
        Ability.CooldownDuration.SetValue(Item->Active.Cooldown);
        Ability.CooldownTags = Spec.GetDynamicSpecSourceTags();   // per-slot cooldown tag
    }
    return Item;
}` },
    { type: 'p', text: 'The Self version is the simplest: commit (cooldown), run the item\'s effect, end. It\'s LocalPredicted, so the cooldown shows immediately, but the effect itself only happens on the server:' },
    { type: 'code', language: 'cpp', caption: 'ZL_GA_ActiveItem.cpp · UZL_GA_ActiveItem_Self', code:
`void UZL_GA_ActiveItem_Self::ActivateAbility(const FGameplayAbilitySpecHandle Handle, const FGameplayAbilityActorInfo* ActorInfo,
    const FGameplayAbilityActivationInfo ActivationInfo, const FGameplayEventData* TriggerEventData)
{
    if (!CommitAbility(Handle, ActorInfo, ActivationInfo))
    {
        EndAbility(Handle, ActorInfo, ActivationInfo, true, true);
        return;
    }

    if (AZeroLockCharacter* Hero = Cast<AZeroLockCharacter>(GetAvatarActorFromActorInfo()))
    {
        ZLActiveItem::Execute(this, Item, Hero, Hero, Hero->GetActorLocation());   // server only inside
    }
    EndAbility(Handle, ActorInfo, ActivationInfo, true, false);
}` },
    { type: 'p', text: 'All three end in the same `Execute`, which reads the item\'s `Active` struct and applies whatever it has, to everyone it hits:' },
    { type: 'code', language: 'cpp', caption: 'ZL_GA_ActiveItem.cpp · ExecuteNow (excerpt)', code:
`for (AZeroLockCharacter* Struck : FindHeroesHit(Active, Hero, Target, Location))
{
    UBaseCharAbilitySystemComponent* StruckASC = Struck->GetMyAbilitySystemComp();
    const bool bHostile = Struck != Hero && !Hero->IsOnSameTeam(Struck);
    if (bHostile && HeroASC->IsUntouchable(StruckASC)) continue;

    if (Active.Damage > 0.f)
    {
        HeroASC->ApplySpiritDamage(StruckASC, Active.Damage, Ability);
    }
    const float Heal = Active.Heal + Struck->GetMyAttributeSet()->GetMaximumHealth() * Active.HealMaxHealthPercent / 100.f;
    if (Heal > 0.f)
    {
        HeroASC->ApplyHeal(StruckASC, Heal);
    }
    if (Active.Barrier > 0.f)
    {
        StruckASC->AddCombatBarrier(Active.Barrier, Active.BarrierDuration);
    }
    if (!Active.TimedStats.IsEmpty() && Active.Duration > 0.f)
    {
        ApplyTimedStats(Ability, Active.TimedStats, Active.Duration, HeroASC, StruckASC);
    }
    // ...statuses, cleanse, damage over time, zones, dashes and pulls
}` },

    { type: 'h', text: 'Rebinding a key without re-granting' },
    { type: 'p', text: 'You can drag active items between the four keys. Moving one only rewrites the spec\'s `InputID`; nothing is re-granted. The cooldown tag is tied to the item, not the key, so a running cooldown follows the item to its new key, and an upgraded item inherits the key and cooldown of the one it replaced.' },

    { type: 'h', text: 'What I took away' },
    { type: 'list', items: [
      '**Find the shape of the content.** A hundred item effects turned out to be a dozen triggers, a dozen conditions and a few dozen actions.',
      '**Data beats assets.** Procs and actives are struct fields the importer fills in, so balancing never touches a Blueprint.',
      '**Use what the hit really did.** Procs read post-mitigation damage, so they can\'t fire on blocked or friendly hits.',
      '**Guard against feedback loops.** One `TGuardValue` stops procs from triggering each other forever.',
    ]},
  ],
}
