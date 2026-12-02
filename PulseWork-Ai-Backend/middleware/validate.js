// Checks req.body against a Zod schema. Bad data never reaches the controller.
export default (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body);
  if (!result.success) {
    const errors = {};
    for (const issue of result.error.issues) errors[issue.path.join(".") || "body"] ??= issue.message;
    return res.status(400).json({ message: "Please check the highlighted fields", errors });
  }
  req.body = result.data; // cleaned data (unknown fields removed)
  next();
};
