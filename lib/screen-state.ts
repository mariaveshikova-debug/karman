export type ScreenDataState = "loading" | "empty" | "error" | "success";

export function readScreenDataState(value: string | string[] | undefined): ScreenDataState {
  switch (value) {
    case "loading":
    case "empty":
    case "error":
      return value;
    default:
      return "success";
  }
}
