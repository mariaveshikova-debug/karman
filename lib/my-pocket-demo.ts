export const pocketDemo = {
  total: 100_000,
  reserved: 55_000,
  otherPocketSavings: 3_000,
  visiblePockets: [
    { id: "trip", title: "На поездку", saved: 15_000, goal: 60_000, icon: "plane" },
    { id: "savings", title: "Мои накопления", saved: 7_000, icon: "piggy" },
  ],
  visiblePlans: [
    {
      title: "Новый год",
      description: "Подарки для семьи и друзей",
      budget: 40_000,
      icon: "gift",
    },
    {
      title: "День рождения друга",
      description: "Выбрать и купить подарок.",
      budget: 5_000,
      icon: "calendar",
    },
  ],
} as const;

export function getPocketBudget(initialBalance: number | null) {
  if (initialBalance === null) return pocketDemo;
  return {
    total: initialBalance / 100,
    reserved: 0,
    otherPocketSavings: 0,
    visiblePockets: [],
    visiblePlans: [],
  };
}
