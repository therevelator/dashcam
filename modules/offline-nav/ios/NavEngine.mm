#import "NavEngine.h"
#include <string>

// Din include/main.h al bibliotecii valhalla-mobile 0.6.6; restul antetelor ei nu ne trebuie.
class ValhallaMobileHttpClient;
std::string route(const char *request, void *actor);
std::string trace_attributes(const char *request, void *actor);
void *create_valhalla_actor(const char *config_path, ValhallaMobileHttpClient *http_client);
void delete_valhalla_actor(void *actor);

@implementation NavEngine {
  void *_actor;
}

- (nullable instancetype)initWithConfigPath:(NSString *)path {
  if (!(self = [super init])) return nil;
  try {
    // fără client HTTP: plăcile vin doar din fișierul de pe telefon
    _actor = create_valhalla_actor(path.UTF8String, nullptr);
  } catch (...) {
    _actor = nullptr;
  }
  return _actor ? self : nil;
}

static NSString *text(const std::string &s) {
  return [[NSString alloc] initWithBytes:s.data() length:s.size() encoding:NSUTF8StringEncoding] ?: @"{\"code\":-1,\"message\":\"not UTF-8\"}";
}

- (NSString *)route:(NSString *)request {
  return text(::route(request.UTF8String, _actor));
}

- (NSString *)attributes:(NSString *)request {
  return text(::trace_attributes(request.UTF8String, _actor));
}

- (void)dealloc {
  if (_actor) delete_valhalla_actor(_actor);
}

@end
