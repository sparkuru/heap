import type { Command } from "commander";
import { addTodo, finishTodo, listTodos } from "../utils/todo-store.js";

function run(action: () => void): void {
  try {
    action();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message.replace(/[\p{Cc}\p{Bidi_Control}]/gu, "?"));
    process.exitCode = 1;
  }
}

export function registerTodoCommand(program: Command): void {
  const todo = program.command("todo").description("Review project ideas");
  todo
    .command("list", { isDefault: true })
    .allowExcessArguments(false)
    .description("List pending ideas")
    .option("--all", "Include handled ideas")
    .action(({ all }: { all?: boolean }) =>
      run(() => {
        const entries = listTodos(process.cwd()).filter(
          (entry) => all === true || !entry.done,
        );
        if (!entries.length)
          console.log(all ? "No ideas." : "No pending ideas.");
        for (const entry of entries) {
          console.log(
            `[${entry.done ? "done" : "pending"}] ${entry.id} ${entry.text}`,
          );
        }
      }),
    );
  todo
    .command("add <text>")
    .allowExcessArguments(false)
    .description("Record a project idea")
    .action((text: string) =>
      run(() => {
        const saved = addTodo(process.cwd(), text);
        console.log(`${saved.id} ${saved.text}`);
      }),
    );
  todo
    .command("done <id>")
    .allowExcessArguments(false)
    .description("Mark an idea handled by full ID")
    .action((id: string) =>
      run(() => {
        finishTodo(process.cwd(), id);
        console.log(`Handled ${id}`);
      }),
    );
}
