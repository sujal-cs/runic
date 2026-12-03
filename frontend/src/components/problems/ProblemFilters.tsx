import { TextInput } from "@/components/ui/Field";
import { Card } from "@/components/ui/Card";
import SelectMenu from "@/components/ui/SelectMenu";

interface ProblemFiltersProps {
  query: string;
  difficulty: string;
  tag: string;
  sort: string;
  tags: string[];
  onQueryChange: (value: string) => void;
  onDifficultyChange: (value: string) => void;
  onTagChange: (value: string) => void;
  onSortChange: (value: string) => void;
}

export default function ProblemFilters({
  query,
  difficulty,
  tag,
  sort,
  tags,
  onQueryChange,
  onDifficultyChange,
  onTagChange,
  onSortChange,
}: ProblemFiltersProps) {
  return (
    <Card className="mb-4 grid grid-cols-1 gap-2.5 p-3 sm:grid-cols-2 lg:grid-cols-4">
      <TextInput
        aria-label="Search problems"
        placeholder="Search by title…"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        className="sm:col-span-2 lg:col-span-1"
      />
      <SelectMenu
        ariaLabel="Difficulty"
        value={difficulty}
        onChange={onDifficultyChange}
        options={[
          { value: "", label: "All difficulties" },
          { value: "Easy", label: "Easy" },
          { value: "Medium", label: "Medium" },
          { value: "Hard", label: "Hard" },
          { value: "Unrated", label: "Unrated" },
        ]}
      />
      <SelectMenu
        ariaLabel="Tag"
        value={tag}
        onChange={onTagChange}
        options={[
          { value: "", label: "All tags" },
          ...tags.map((value) => ({ value, label: value })),
        ]}
        menuClassName="left-0 right-auto w-full min-w-[220px]"
      />
      <SelectMenu
        ariaLabel="Sort order"
        value={sort}
        onChange={onSortChange}
        options={[
          { value: "id", label: "Sort by #" },
          { value: "title", label: "Sort by title" },
          { value: "difficulty", label: "Sort by difficulty" },
        ]}
      />
    </Card>
  );
}
