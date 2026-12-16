import { PocketIcon } from "@/components/pocket-icon";
import { SavingsProgress } from "@/components/savings-progress";
import { formatRubles } from "@/lib/my-pocket";

interface SavingsPocketCardProps {
  title: string;
  saved: number;
  goal?: number;
  icon: "plane" | "piggy";
}

export function SavingsPocketCard({ title, saved, goal, icon }: SavingsPocketCardProps) {
  return (
    <article className="pocket-panel pocket-saving">
      <div className="pocket-saving-heading">
        <span className={`pocket-icon-tile pocket-icon-tile--${icon}`}>
          <PocketIcon name={icon} />
        </span>
        <div>
          <h3>{title}</h3>
          <p className="pocket-description">
            {formatRubles(saved)}{goal !== undefined && ` из ${formatRubles(goal)}`}
          </p>
          {goal === undefined && (
            <p className="pocket-description pocket-no-goal">Без конкретной цели</p>
          )}
        </div>
      </div>
      {goal !== undefined && (
        <SavingsProgress title={title} saved={saved} goal={goal} />
      )}
    </article>
  );
}
