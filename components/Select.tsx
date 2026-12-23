import type { ComponentProps } from "react";

/**
 * A list in a form. React leaves a list's default as it was when the page opened, so once a form was
 * saved (which resets it) the list showed the old choice, and the next save sent that. Here a new
 * default makes it a new list. A list that isn't sent with a form (value + onChange) stays a plain select.
 */
export function Select({ defaultValue, ...rest }: Omit<ComponentProps<"select">, "value"> & { defaultValue: string | undefined }) {
  return <select key={defaultValue ?? ""} defaultValue={defaultValue} {...rest} />;
}
