

@Configuration public class OpenApiConfig { @Bean OpenAPI memoOpenApi(){return new OpenAPI().info(new Info().title("NOVA Memo Portal API").version("1.0").description("Board and Committee memo tracking workflow"));} }
