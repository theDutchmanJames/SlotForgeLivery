// Livery's native geometry add-on: exact 2D shapes with Manifold's CrossSection
// and Clipper2, for masks, outlines and areas.
//
// A thin layer: plain numbers, strings and typed arrays in and out, as in
// SlotForge Foundry's add-on. Shapes travel as arrays of Float64Array, one per
// contour, each x0 y0 x1 y1 ... in drawing units. src/geometry.cts checks what
// comes in before it gets here; this layer checks again, so a bad value is a
// JavaScript error and never a crash.
#include <napi.h>

#include <cmath>
#include <string>
#include <vector>

#include "clipper2/clipper.h"
#include "manifold/cross_section.h"

using namespace manifold;

namespace {

// ── Conversions ────────────────────────────────────────────────────────────

Polygons ToPolys(Napi::Env env, const Napi::Value& value) {
  if (!value.IsArray()) throw Napi::TypeError::New(env, "A shape is a list of contours.");
  Napi::Array list = value.As<Napi::Array>();
  Polygons polys;
  polys.reserve(list.Length());
  for (uint32_t i = 0; i < list.Length(); i++) {
    Napi::Value item = list.Get(i);
    if (!item.IsTypedArray() || item.As<Napi::TypedArray>().TypedArrayType() != napi_float64_array)
      throw Napi::TypeError::New(env, "A contour is a Float64Array of x, y pairs.");
    Napi::Float64Array flat = item.As<Napi::Float64Array>();
    if (flat.ElementLength() % 2) throw Napi::TypeError::New(env, "A contour needs whole x, y pairs.");
    SimplePolygon poly;
    const size_t n = flat.ElementLength() / 2;
    poly.reserve(n);
    for (size_t j = 0; j < n; j++) {
      const double x = flat[2 * j], y = flat[2 * j + 1];
      if (!std::isfinite(x) || !std::isfinite(y)) throw Napi::RangeError::New(env, "A point is not a number.");
      poly.push_back({x, y});
    }
    if (n >= 3) polys.push_back(std::move(poly));
  }
  return polys;
}

Clipper2Lib::PathsD ToPaths(Napi::Env env, const Napi::Value& value) {
  Clipper2Lib::PathsD paths;
  for (const SimplePolygon& poly : ToPolys(env, value)) {
    Clipper2Lib::PathD path;
    path.reserve(poly.size());
    for (const vec2& p : poly) path.emplace_back(p.x, p.y);
    paths.push_back(std::move(path));
  }
  return paths;
}

// Open lines may have two points, which ToPolys leaves out.
Clipper2Lib::PathsD ToOpenPaths(Napi::Env env, const Napi::Value& value) {
  if (!value.IsArray()) throw Napi::TypeError::New(env, "A line is a list of paths.");
  Napi::Array list = value.As<Napi::Array>();
  Clipper2Lib::PathsD paths;
  for (uint32_t i = 0; i < list.Length(); i++) {
    Napi::Value item = list.Get(i);
    if (!item.IsTypedArray() || item.As<Napi::TypedArray>().TypedArrayType() != napi_float64_array)
      throw Napi::TypeError::New(env, "A path is a Float64Array of x, y pairs.");
    Napi::Float64Array flat = item.As<Napi::Float64Array>();
    Clipper2Lib::PathD path;
    for (size_t j = 0; j + 1 < flat.ElementLength(); j += 2) {
      if (!std::isfinite(flat[j]) || !std::isfinite(flat[j + 1]))
        throw Napi::RangeError::New(env, "A point is not a number.");
      path.emplace_back(flat[j], flat[j + 1]);
    }
    if (path.size() >= 2) paths.push_back(std::move(path));
  }
  return paths;
}

Napi::Array FromPolys(Napi::Env env, const Polygons& polys) {
  Napi::Array out = Napi::Array::New(env, polys.size());
  for (size_t i = 0; i < polys.size(); i++) {
    Napi::Float64Array flat = Napi::Float64Array::New(env, polys[i].size() * 2);
    for (size_t j = 0; j < polys[i].size(); j++) {
      flat[2 * j] = polys[i][j].x;
      flat[2 * j + 1] = polys[i][j].y;
    }
    out.Set(static_cast<uint32_t>(i), flat);
  }
  return out;
}

Napi::Array FromPaths(Napi::Env env, const Clipper2Lib::PathsD& paths) {
  Napi::Array out = Napi::Array::New(env, paths.size());
  for (size_t i = 0; i < paths.size(); i++) {
    Napi::Float64Array flat = Napi::Float64Array::New(env, paths[i].size() * 2);
    for (size_t j = 0; j < paths[i].size(); j++) {
      flat[2 * j] = paths[i][j].x;
      flat[2 * j + 1] = paths[i][j].y;
    }
    out.Set(static_cast<uint32_t>(i), flat);
  }
  return out;
}

std::string Str(const Napi::Value& v, const char* fallback) {
  return v.IsString() ? v.As<Napi::String>().Utf8Value() : std::string(fallback);
}

double Num(Napi::Env env, const Napi::Value& v, double fallback) {
  if (v.IsUndefined()) return fallback;
  if (!v.IsNumber()) throw Napi::TypeError::New(env, "Expected a number.");
  const double n = v.As<Napi::Number>().DoubleValue();
  if (!std::isfinite(n)) throw Napi::RangeError::New(env, "Expected a finite number.");
  return n;
}

// SVG's fill rules, and Clipper's two more.
CrossSection::FillRule Fill(Napi::Env env, const Napi::Value& v) {
  const std::string s = Str(v, "nonzero");
  if (s == "nonzero") return CrossSection::FillRule::NonZero;
  if (s == "evenodd") return CrossSection::FillRule::EvenOdd;
  if (s == "positive") return CrossSection::FillRule::Positive;
  if (s == "negative") return CrossSection::FillRule::Negative;
  throw Napi::TypeError::New(env, "Unknown fill rule: " + s);
}

CrossSection Shape(Napi::Env env, const Napi::Value& polys, const Napi::Value& fill) {
  return CrossSection(ToPolys(env, polys), Fill(env, fill));
}

// ── Functions ──────────────────────────────────────────────────────────────

// boolean(a, b, op, fillA?, fillB?): 'union', 'difference' (a minus b) or 'intersection'.
Napi::Value Boolean(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  const std::string op = Str(info[2], "");
  OpType type;
  if (op == "union") type = OpType::Add;
  else if (op == "difference") type = OpType::Subtract;
  else if (op == "intersection") type = OpType::Intersect;
  else throw Napi::TypeError::New(env, "Unknown operation: " + op);
  CrossSection a = Shape(env, info[0], info[3]), b = Shape(env, info[1], info[4]);
  return FromPolys(env, a.Boolean(b, type).ToPolygons());
}

// union(shapes, fill?): every shape in the list as one, in one pass.
Napi::Value Union(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (!info[0].IsArray()) throw Napi::TypeError::New(env, "union takes a list of shapes.");
  Napi::Array list = info[0].As<Napi::Array>();
  std::vector<CrossSection> shapes;
  shapes.reserve(list.Length());
  for (uint32_t i = 0; i < list.Length(); i++) shapes.push_back(Shape(env, list.Get(i), info[1]));
  return FromPolys(env, CrossSection::BatchBoolean(shapes, OpType::Add).ToPolygons());
}

CrossSection::JoinType Join(Napi::Env env, const Napi::Value& v) {
  const std::string s = Str(v, "round");
  if (s == "round") return CrossSection::JoinType::Round;
  if (s == "miter") return CrossSection::JoinType::Miter;
  if (s == "square") return CrossSection::JoinType::Square;
  if (s == "bevel") return CrossSection::JoinType::Bevel;
  throw Napi::TypeError::New(env, "Unknown join: " + s);
}

// offset(shape, delta, join?, miterLimit?, segments?, fill?): grows (delta > 0) or shrinks a shape.
Napi::Value Offset(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  CrossSection shape = Shape(env, info[0], info[5]);
  const double delta = Num(env, info[1], 0), miter = Num(env, info[3], 2);
  const int segments = static_cast<int>(Num(env, info[4], 0));
  return FromPolys(env, shape.Offset(delta, Join(env, info[2]), miter, segments).ToPolygons());
}

// stroke(lines, width, join?, end?, miterLimit?, tolerance?): the outline of open lines drawn
// at a width, as SVG draws a stroke. end: 'butt', 'round' or 'square'.
Napi::Value Stroke(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  const Clipper2Lib::PathsD lines = ToOpenPaths(env, info[0]);
  const double width = Num(env, info[1], 1), miter = Num(env, info[4], 4),
               tolerance = Num(env, info[5], 0.01);
  if (width <= 0) return Napi::Array::New(env, 0);
  const std::string join = Str(info[2], "round"), end = Str(info[3], "butt");
  Clipper2Lib::JoinType jt = join == "miter"    ? Clipper2Lib::JoinType::Miter
                             : join == "bevel"  ? Clipper2Lib::JoinType::Bevel
                             : join == "square" ? Clipper2Lib::JoinType::Square
                                                : Clipper2Lib::JoinType::Round;
  Clipper2Lib::EndType et = end == "round"    ? Clipper2Lib::EndType::Round
                            : end == "square" ? Clipper2Lib::EndType::Square
                                              : Clipper2Lib::EndType::Butt;
  Clipper2Lib::PathsD out = Clipper2Lib::InflatePaths(lines, width / 2, jt, et, miter, 6, tolerance);
  // One clean shape, with crossings and overlaps of the line merged.
  out = Clipper2Lib::Union(out, Clipper2Lib::FillRule::NonZero, 6);
  return FromPaths(env, out);
}

// area(shape, fill?): the area in square drawing units, holes taken off.
Napi::Value Area(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  return Napi::Number::New(env, Shape(env, info[0], info[1]).Area());
}

// simplify(shape, epsilon, fill?): drops points that move the outline less than epsilon.
Napi::Value Simplify(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  CrossSection shape = Shape(env, info[0], info[2]);
  return FromPolys(env, shape.Simplify(Num(env, info[1], 1e-6)).ToPolygons());
}

// pieces(shape, fill?): each separate piece on its own, with its holes.
Napi::Value Pieces(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  std::vector<CrossSection> parts = Shape(env, info[0], info[1]).Decompose();
  Napi::Array out = Napi::Array::New(env, parts.size());
  for (size_t i = 0; i < parts.size(); i++) out.Set(static_cast<uint32_t>(i), FromPolys(env, parts[i].ToPolygons()));
  return out;
}

Napi::Value Version(const Napi::CallbackInfo& info) {
  Napi::Object v = Napi::Object::New(info.Env());
  v.Set("addon", "0.1.0");
  v.Set("manifold", "3.5.5");
  v.Set("clipper2", CLIPPER2_VERSION);
  return v;
}

Napi::Object Init(Napi::Env env, Napi::Object exports) {
  exports.Set("boolean", Napi::Function::New(env, Boolean));
  exports.Set("union", Napi::Function::New(env, Union));
  exports.Set("offset", Napi::Function::New(env, Offset));
  exports.Set("stroke", Napi::Function::New(env, Stroke));
  exports.Set("area", Napi::Function::New(env, Area));
  exports.Set("simplify", Napi::Function::New(env, Simplify));
  exports.Set("pieces", Napi::Function::New(env, Pieces));
  exports.Set("version", Napi::Function::New(env, Version));
  return exports;
}

}  // namespace

NODE_API_MODULE(livery_native, Init)
