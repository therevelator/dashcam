import Foundation

// Motorul de rute de pe iPhone, cu codul aplicației (NavEngine.mm, NavFiles.swift), în simulator.
// main <romania-nav.tar> <valhalla.json> [folder cu fusurile orare]. Fără ultimul arată ce răspunde motorul fără ele.
setvbuf(stdout, nil, _IONBF, 0)
let args = CommandLine.arguments
let tar = args[1]
let tiles = String(tar.dropLast(4))

func fail(_ s: String) -> Never {
  print("EȘEC:", s)
  exit(1)
}
func json(_ s: String) -> [String: Any] {
  (try? JSONSerialization.jsonObject(with: Data(s.utf8))) as? [String: Any] ?? [:]
}

try NavFiles.unpack(tar, URL(fileURLWithPath: tiles))
let zones = args.count > 3
if zones { try NavFiles.installZones(from: URL(fileURLWithPath: args[3])) }

var config = json(try String(contentsOfFile: args[2], encoding: .utf8))
var mjolnir = config["mjolnir"] as! [String: Any]
mjolnir["tile_dir"] = tiles
config["mjolnir"] = mjolnir
let path = FileManager.default.temporaryDirectory.appendingPathComponent("valhalla-test.json")
try JSONSerialization.data(withJSONObject: config).write(to: path)
guard let engine = NavEngine(configPath: path.path) else { fail("motorul nu pornește") }

typealias Point = (Double, Double)
func ask(_ from: Point, _ to: Point, _ costing: String, _ options: String) -> String {
  engine.route(#"{"locations":[{"lat":\#(from.0),"lon":\#(from.1)},{"lat":\#(to.0),"lon":\#(to.1)}],"costing":"\#(costing)","costing_options":{"\#(costing)":\#(options)},"units":"kilometers","language":"ro-RO"}"#)
}
let badeni: Point = (45.34766, 25.16381)
let leaota: Point = (45.32280, 25.31620)
let car = #"{"use_tracks":1,"service_penalty":0}"#
let foot = #"{"max_hiking_difficulty":3,"use_tracks":1}"#

if !zones {
  let answer = ask(badeni, leaota, "auto", car)
  print("fără fusuri orare:", answer.prefix(300))
  if json(answer)["trip"] != nil { fail("merge și fără fusuri orare, deci nu ele lipseau") }
  exit(0)
}

func check(_ name: String, _ from: Point, _ to: Point, _ costing: String, _ options: String, _ km: ClosedRange<Double>) -> String {
  let t0 = Date()
  let answer = ask(from, to, costing, options)
  guard let trip = json(answer)["trip"] as? [String: Any], let length = (trip["summary"] as? [String: Any])?["length"] as? Double else { fail("\(name): \(answer.prefix(300))") }
  print(name, costing, length, "km,", Int(Date().timeIntervalSince(t0) * 1000), "ms")
  if !km.contains(length) { fail("\(name): \(length) km") }
  return (trip["legs"] as! [[String: Any]])[0]["shape"] as! String
}
_ = check("Bădeni - Leaota", badeni, leaota, "auto", car, 8...40)
let shape = check("Bădeni - Leaota", badeni, leaota, "pedestrian", foot, 8...30)
_ = check("Câmpulung - Târgoviște", (45.2697, 25.0461), (44.9254, 25.4567), "auto", car, 50...120)
_ = check("București - Brașov", (44.4268, 26.1025), (45.6427, 25.5887), "auto", "{}", 150...230)

let body: [String: Any] = ["encoded_polyline": shape, "shape_match": "walk_or_snap", "costing": "pedestrian", "costing_options": ["pedestrian": json(foot)], "filters": ["attributes": ["edge.length", "edge.use", "edge.sac_scale"], "action": "include"]]
let ground = engine.attributes(String(decoding: try JSONSerialization.data(withJSONObject: body), as: UTF8.self))
guard let edges = json(ground)["edges"] as? [Any], !edges.isEmpty else { fail("pe ce mergi: \(ground.prefix(300))") }
print("pe ce mergi:", edges.count, "bucăți")
print("OK")
