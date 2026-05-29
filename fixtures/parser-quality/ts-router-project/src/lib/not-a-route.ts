export const routeLiteralTrap = "/api/not-a-real-route";

function helperHandlerTrap() {
  return routeLiteralTrap;
}

export const trapName = helperHandlerTrap.name;
