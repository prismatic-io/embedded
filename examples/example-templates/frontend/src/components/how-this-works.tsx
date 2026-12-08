import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { docsUrl, type TemplateId, template } from "@/templates/catalog";

/** Links a template page to its page in Prismatic's docs gallery. */
export function HowThisWorks({ id }: { id: TemplateId }) {
  return (
    <Button variant="outline" size="sm" asChild>
      <a href={docsUrl(template(id))} target="_blank" rel="noreferrer">
        <BookOpen data-icon="inline-start" />
        How this works
      </a>
    </Button>
  );
}
