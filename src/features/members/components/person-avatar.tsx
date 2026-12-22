import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

const initialsOf = (name: string) => {
  // Words that start with a letter: "Jo Park (you)" is JP.
  const words = name.split(/\s+/).filter((word) => /^[\p{L}\p{N}]/u.test(word));
  const letters = [words[0], words.length > 1 ? words.at(-1) : ""];
  return letters.map((word) => [...(word ?? "")][0] ?? "").join("");
};

/** Someone's picture, or their initials. Decorative: put the name beside it. */
export const PersonAvatar = ({
  name,
  imageUrl,
  className,
}: {
  name: string;
  imageUrl?: string | null;
  className?: string;
}) => (
  <Avatar aria-hidden className={cn("size-7", className)}>
    {imageUrl && <AvatarImage src={imageUrl} alt="" />}
    <AvatarFallback className="text-foreground text-[10px] leading-none font-semibold uppercase">
      {initialsOf(name)}
    </AvatarFallback>
  </Avatar>
);
