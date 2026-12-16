import styles from "./savings-progress.module.css";

export function SavingsProgress({ title, saved, goal, size = "card", label = `Прогресс накопления: ${title}` }: {
  title: string;
  saved: number;
  goal: number;
  size?: "card" | "detail";
  label?: string;
}) {
  return (
    <progress
      className={styles.progress}
      data-size={size}
      aria-label={label}
      value={Math.min(saved, goal)}
      max={goal}
    />
  );
}
