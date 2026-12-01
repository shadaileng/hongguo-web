import { defineComponent, h, type Component, type PropType, type VNodeChild } from 'vue';
import type { SchemaNode } from '@hongguo/schema';
import { componentRegistry } from '../schema/registry';
import {
  evaluateWhen,
  resolveValue,
  type ActionDispatch,
  type RuntimeContext,
} from '../schema/runtime';

/**
 * Recursively renders a schema node tree. All behaviour comes from the node:
 * `props` are resolved bindings, `on` becomes an action map, `repeat` expands
 * the node per item and `when` gates rendering.
 */
function renderNode(
  node: SchemaNode,
  scope: Record<string, unknown>,
  ctx: RuntimeContext,
  dispatch: ActionDispatch,
): VNodeChild {
  if (!evaluateWhen(node.when, scope, ctx)) return null;

  if (node.repeat) {
    const repeat = node.repeat;
    const list = resolveValue(repeat.over, scope, ctx);
    const items = Array.isArray(list) ? list : [];
    const template: SchemaNode = { ...node, repeat: undefined };
    return items.map((item, index) =>
      renderNode(
        template,
        { ...scope, [repeat.as]: item, [repeat.indexAs ?? 'index']: index },
        ctx,
        dispatch,
      ),
    );
  }

  const known = componentRegistry[node.type];
  const component = (known ?? componentRegistry.unknown) as Component;

  const props = resolveValue<Record<string, unknown>>(node.props ?? {}, scope, ctx);
  if (!known) props.nodeType = node.type;

  const actions: Record<string, (event?: unknown) => void> = {};
  for (const [event, action] of Object.entries(node.on ?? {})) {
    actions[event] = (payload?: unknown) => dispatch(action, payload, scope);
  }

  const slots: Record<string, () => VNodeChild[]> = {};
  if (node.children?.length) {
    slots.default = () => node.children!.map((child) => renderNode(child, scope, ctx, dispatch));
  }
  for (const [name, value] of Object.entries(node.slots ?? {})) {
    const list = Array.isArray(value) ? value : [value];
    slots[name] = () => list.map((child) => renderNode(child, scope, ctx, dispatch));
  }
  if (!slots.default) slots.default = () => [];

  return h(component, { ...props, actions, class: node.class }, slots);
}

export const SchemaRenderer = defineComponent({
  name: 'SchemaRenderer',
  props: {
    node: { type: Object as PropType<SchemaNode>, required: true },
    scope: { type: Object as PropType<Record<string, unknown>>, default: () => ({}) },
    ctx: { type: Object as PropType<RuntimeContext>, required: true },
    dispatch: { type: Function as PropType<ActionDispatch>, required: true },
  },
  setup(props) {
    return () => renderNode(props.node, props.scope, props.ctx, props.dispatch);
  },
});

export default SchemaRenderer;
