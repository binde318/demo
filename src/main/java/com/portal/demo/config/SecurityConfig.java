

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.cache.Cache;
import org.springframework.cache.concurrent.ConcurrentMapCache;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.config.annotation.ObjectPostProcessor;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.AuthenticationFailureHandler;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.io.IOException;
import java.net.UnknownHostException;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@Configuration
@EnableMethodSecurity
public class SecurityConfig {
  @Value("${app.security.enabled:false}")
  boolean enabled;

  @Bean
  SecurityFilterChain security(HttpSecurity http, @Qualifier("cors") CorsConfigurationSource corsConfigurationSource) throws Exception {
    http.csrf(c -> c.disable())
        .cors(cors -> cors.configurationSource(corsConfigurationSource))
        .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS));
    if (!enabled) {
      http.authorizeHttpRequests(a -> a.anyRequest().permitAll());
      return http.build();
    }
    http.authorizeHttpRequests(a -> a
            .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
            .requestMatchers("/api/readiness", "/actuator/**", "/swagger-ui/**", "/swagger-ui.html", "/v3/api-docs/**").permitAll()
            .anyRequest().authenticated())
        .exceptionHandling(e -> e.authenticationEntryPoint(authenticationEntryPoint()))
        .oauth2ResourceServer(o -> o
            .jwt(j -> j.jwtAuthenticationConverter(this::convert))
            .authenticationEntryPoint(authenticationEntryPoint())
            // JwtAuthenticationProvider failures happen inside BearerTokenAuthenticationFilter.
            // Configure that filter explicitly so a JWK/DNS outage cannot escape as a raw
            // servlet exception (and be misrepresented to the frontend as a bad token).
            .withObjectPostProcessor(new ObjectPostProcessor<BearerTokenAuthenticationFilter>() {
              @Override
              public BearerTokenAuthenticationFilter postProcess(BearerTokenAuthenticationFilter filter) {
                filter.setAuthenticationFailureHandler(authenticationFailureHandler());
                return filter;
              }
            }));
    return http.build();
  }

  /**
   * Uses Entra's stable signing-key endpoint directly. JwtDecoders.fromIssuerLocation
   * performs issuer discovery before it can validate the first request; a short DNS
   * outage during a network switch therefore made every token look invalid. Nimbus
   * caches fetched signing keys, so established sessions tolerate temporary outages.
   */
  @Bean
  @ConditionalOnProperty(name = "app.security.enabled", havingValue = "true")
  JwtDecoder jwtDecoder(
      @Value("${spring.security.oauth2.resourceserver.jwt.issuer-uri}") String issuer,
      @Value("${spring.security.oauth2.resourceserver.jwt.jwk-set-uri}") String jwkSetUri,
      @Value("${app.security.trusted-issuers:}") String configuredTrustedIssuers,
      @Value("${app.security.audience:}") String audience,
      Cache entraSigningKeys) {
    NimbusJwtDecoder decoder = NimbusJwtDecoder.withJwkSetUri(jwkSetUri).cache(entraSigningKeys).build();
    Set<String> trustedIssuers = Arrays.stream((issuer + "," + configuredTrustedIssuers).split(","))
        .map(String::trim)
        .filter(value -> !value.isBlank())
        .collect(Collectors.toUnmodifiableSet());
    OAuth2TokenValidator<Jwt> issuerValidator = jwt -> trustedIssuers.contains(jwt.getIssuer().toString())
        ? OAuth2TokenValidatorResult.success()
        : OAuth2TokenValidatorResult.failure(new OAuth2Error("invalid_token", "The token issuer is not trusted.", null));
    OAuth2TokenValidator<Jwt> audienceValidator = jwt -> audience.isBlank()
            || jwt.getAudience().contains(audience)
            || jwt.getAudience().contains("api://" + audience)
        ? OAuth2TokenValidatorResult.success()
        : OAuth2TokenValidatorResult.failure(new OAuth2Error("invalid_token", "The token was not issued for this application.", null));
    decoder.setJwtValidator(new org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator<>(
        JwtValidators.createDefault(), issuerValidator, audienceValidator));
    return decoder;
  }

  /** Keeps previously fetched keys available for the lifetime of this backend process. */
  @Bean
  Cache entraSigningKeys() {
    return new ConcurrentMapCache("entraSigningKeys");
  }

  private AbstractAuthenticationToken convert(org.springframework.security.oauth2.jwt.Jwt jwt) {
    JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
    converter.setJwtGrantedAuthoritiesConverter(value -> {
      List<String> roles = value.getClaimAsStringList("roles");
      return roles == null
          ? List.<GrantedAuthority>of()
          : roles.stream()
              .<GrantedAuthority>map(role -> new SimpleGrantedAuthority("ROLE_" + role.replaceFirst("^ROLE_", "")))
              .toList();
    });
    return converter.convert(jwt);
  }

  @Bean
  AuthenticationEntryPoint authenticationEntryPoint() {
    return new AuthenticationEntryPoint() {
      private final ObjectMapper json = new ObjectMapper();

      @Override
      public void commence(HttpServletRequest request, HttpServletResponse response, AuthenticationException exception) throws IOException {
        boolean unavailable = authenticationServiceUnavailable(exception);
        response.setStatus(unavailable ? HttpServletResponse.SC_SERVICE_UNAVAILABLE : HttpServletResponse.SC_UNAUTHORIZED);
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        json.writeValue(response.getOutputStream(), Map.of(
            "timestamp", Instant.now().toString(),
            "code", unavailable ? "AUTHENTICATION_UNAVAILABLE" : "TOKEN_INVALID",
            "message", unavailable
                ? "Authentication cannot be verified while Microsoft Entra is unreachable. Keep this form open and retry when the network recovers."
                : "Your sign-in session is invalid or has expired. Sign in again and retry."));
      }

      private boolean contains(Throwable error, Class<?> type) {
        for (Throwable current = error; current != null; current = current.getCause()) {
          if (type.isInstance(current)) return true;
        }
        return false;
      }

      /**
       * Spring wraps a failed Entra JWK download in a JwtException before it reaches
       * the entry point. That failure is not evidence that the user's token is bad;
       * it means this API cannot currently obtain the public key needed to verify it.
       */
      private boolean authenticationServiceUnavailable(Throwable error) {
        return contains(error, UnknownHostException.class)
            || contains(error, java.net.ConnectException.class)
            || contains(error, java.net.SocketTimeoutException.class)
            || contains(error, java.net.SocketException.class)
            || containsMessage(error, "Couldn't retrieve remote JWK set");
      }

      private boolean containsMessage(Throwable error, String text) {
        for (Throwable current = error; current != null; current = current.getCause()) {
          if (current.getMessage() != null && current.getMessage().contains(text)) return true;
        }
        return false;
      }
    };
  }

  /**
   * The resource-server filter catches authentication-provider errors itself, before
   * Spring MVC exception handling is involved. Delegate its failure path to the same
   * JSON entry point used for missing and invalid bearer tokens.
   */
  @Bean
  AuthenticationFailureHandler authenticationFailureHandler() {
    return (request, response, exception) -> {
      org.slf4j.LoggerFactory.getLogger(SecurityConfig.class).warn(
          "Rejected bearer token for {} {}: {}",
          request.getMethod(),
          request.getRequestURI(),
          exception.getMessage());
      authenticationEntryPoint().commence(request, response, exception);
    };
  }

  @Bean
  CorsConfigurationSource cors() {
    CorsConfiguration config = new CorsConfiguration();
    config.setAllowedOriginPatterns(List.of("http://localhost:*", "http://127.0.0.1:*", "https://*.novabank.ng"));
    config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
    config.setAllowedHeaders(List.of("Authorization", "Content-Type"));
    config.setAllowCredentials(true);
    UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
    source.registerCorsConfiguration("/**", config);
    return source;
  }
}
