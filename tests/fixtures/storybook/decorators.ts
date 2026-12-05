export function Component(
  _options: Record<string, unknown> = {}
): ClassDecorator {
  void _options;
  return () => undefined;
}

export function Input(
  _options?: Record<string, unknown> | string
): PropertyDecorator {
  void _options;
  return () => undefined;
}

export function Output(): PropertyDecorator {
  return () => undefined;
}

export class EventEmitter<T = unknown> {
  private readonly listeners: Array<(value: T) => void> = [];

  subscribe(listener: (value: T) => void): { unsubscribe(): void } {
    this.listeners.push(listener);
    return {
      unsubscribe: () => {
        const index = this.listeners.indexOf(listener);
        if (index >= 0) this.listeners.splice(index, 1);
      },
    };
  }

  emit(value: T): void {
    for (const listener of this.listeners) listener(value);
  }
}
