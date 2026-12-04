/** @type {import('@astryxdesign/cli/authoring').AstryxIntegration} */
export default {
  components: './components',
  docs: './docs',
  agentDocs: {
    append: [
      'Use the llm-arch-diagram/2 scene API to author and verify LLM architecture diagrams. The draw-llm-architecture skill has the procedure.',
    ],
  },
};
