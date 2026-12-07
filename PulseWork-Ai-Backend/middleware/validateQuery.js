export default (schema) => (req, res, next) => {
  const result = schema.safeParse(req.query);
  if (!result.success) {
    const errors = {};
    for (const issue of result.error.issues) {
      errors[issue.path.join(".") || "query"] ??= issue.message;
    }
    return res.status(400).json({ message: "Please check the query parameters", errors });
  }
  req.validatedQuery = result.data;
  next();
};
