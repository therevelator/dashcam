#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// Valhalla, cu cereri și răspunsuri JSON. Se folosește de pe un singur fir.
@interface NavEngine : NSObject
- (nullable instancetype)initWithConfigPath:(NSString *)path;
- (NSString *)route:(NSString *)request;
- (NSString *)attributes:(NSString *)request;
@end

NS_ASSUME_NONNULL_END
