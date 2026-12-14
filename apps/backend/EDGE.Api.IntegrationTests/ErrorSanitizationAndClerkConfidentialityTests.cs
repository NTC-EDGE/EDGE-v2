using System;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using EDGE.Api.Middleware;
using EDGE.Api.Middleware.Strategies;
using EDGE.Application.Common.Exceptions;
using EDGE.Application.Common.Interfaces;
using EDGE.Infrastructure.Services;
using FluentAssertions;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace EDGE.Api.IntegrationTests;

public class ErrorSanitizationAndClerkConfidentialityTests
{
    private sealed class StubHttpMessageHandler(Func<HttpRequestMessage, HttpResponseMessage> responder) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            => Task.FromResult(responder(request));
    }

    [Theory]
    [InlineData("Clerk create user failed: 422 Unprocessable Entity")]
    [InlineData("An account with this email already exists in Clerk.")]
    [InlineData("Cloudflare R2 configuration is incomplete. AccessKeyId is required.")]
    [InlineData("StorageEncryption:MasterEncryptionKey must be configured in UserSecrets.")]
    [InlineData("Connection string 'DefaultConnection' was not found in ConnectionStrings.")]
    [InlineData("Port 465 (Implicit SSL) is not supported by .NET SmtpClient.")]
    [InlineData("Failed to deserialize System.Text.Json payload")]
    [InlineData("Sequence contains more than one matching element")]
    public void ErrorMessageSanitizer_MasksConfidentialTechnicalMessages(string rawMessage)
    {
        var fallback = "The request could not be completed. Please try again later.";
        var sanitized = ErrorMessageSanitizer.SanitizeForClient(rawMessage, fallback);

        sanitized.Should().Be(fallback);
        sanitized.Should().NotContainEquivalentOf("clerk");
    }

    [Fact]
    public void ErrorMessageSanitizer_PreservesCleanBusinessRuleMessages_AndStripsParameterSuffix()
    {
        ErrorMessageSanitizer
            .SanitizeForClient("An account with this email address already exists.")
            .Should()
            .Be("An account with this email address already exists.");

        ErrorMessageSanitizer
            .SanitizeForClient("Logo file exceeds maximum allowed size. (Parameter 'fileBytes')")
            .Should()
            .Be("Logo file exceeds maximum allowed size.");
    }

    [Fact]
    public void ExceptionStrategies_NeverExposeRawInternalOrJsonDetails()
    {
        var invalidOpStrategy = new InvalidOperationExceptionStrategy();
        var (status1, msg1, _) = invalidOpStrategy.Handle(
            new InvalidOperationException("Clerk get users by email failed: 401 Unauthorized"));
        status1.Should().Be(HttpStatusCode.BadRequest);
        msg1.Should().NotContainEquivalentOf("clerk");

        var payloadStrategy = new HttpPayloadExceptionStrategy();
        var (status2, msg2, errors2) = payloadStrategy.Handle(
            new JsonException("The JSON value could not be converted to EDGE.Application.CreateFieldOfficeCommand."));
        status2.Should().Be(HttpStatusCode.BadRequest);
        msg2.Should().NotContain("CreateFieldOfficeCommand");
        errors2.Should().BeNull();

        var argStrategy = new ArgumentExceptionStrategy();
        var (status3, msg3, errors3) = argStrategy.Handle(
            new ArgumentNullException("secretTenantKey"));
        status3.Should().Be(HttpStatusCode.BadRequest);
        msg3.Should().NotContain("secretTenantKey");
        errors3.Should().BeNull();

        var idpStrategy = new IdentityProviderExceptionStrategy();
        var (status4, msg4, _) = idpStrategy.Handle(
            new IdentityProviderException(
                "Unable to create the user account right now. Please try again later.",
                "Clerk create user failed: pk_test_123",
                "provider_error",
                isTransient: true));
        status4.Should().Be(HttpStatusCode.ServiceUnavailable);
        msg4.Should().Be("Unable to create the user account right now. Please try again later.");
        msg4.Should().NotContainEquivalentOf("clerk");
    }

    [Fact]
    public async Task ClerkUserService_ThrowsConfidentialIdentityProviderException_OnDuplicateAndGenericErrors()
    {
        var duplicateHandler = new StubHttpMessageHandler(_ => new HttpResponseMessage(HttpStatusCode.UnprocessableEntity)
        {
            Content = new StringContent(
                """{"errors":[{"code":"form_identifier_exists","message":"Email already taken","long_message":"That email address is taken in Clerk."}]}""",
                Encoding.UTF8,
                "application/json")
        });
        var httpClient1 = new HttpClient(duplicateHandler) { BaseAddress = new Uri("https://api.clerk.test/v1/") };
        var service1 = new ClerkUserService(httpClient1, NullLogger<ClerkUserService>.Instance);

        var act1 = () => service1.CreateUserAsync(new CreateClerkUserPayload
        {
            EmailAddress = "duplicate@ntc.gov.ph",
            FirstName = "Test",
            LastName = "User",
            Password = "Password123!"
        });

        var ex1 = (await act1.Should().ThrowAsync<IdentityProviderException>()).Which;
        ex1.ErrorCode.Should().Be("duplicate_email");
        ex1.UserMessage.Should().Be("An account with this email address already exists.");
        ex1.UserMessage.Should().NotContainEquivalentOf("clerk");

        var genericErrorHandler = new StubHttpMessageHandler(_ => new HttpResponseMessage(HttpStatusCode.InternalServerError)
        {
            Content = new StringContent(
                """{"errors":[{"code":"internal_clerk_error","message":"Clerk backend internal failure"}]}""",
                Encoding.UTF8,
                "application/json")
        });
        var httpClient2 = new HttpClient(genericErrorHandler) { BaseAddress = new Uri("https://api.clerk.test/v1/") };
        var service2 = new ClerkUserService(httpClient2, NullLogger<ClerkUserService>.Instance);

        var act2 = () => service2.CreateUserAsync(new CreateClerkUserPayload
        {
            EmailAddress = "user@ntc.gov.ph",
            FirstName = "Test",
            LastName = "User",
            Password = "Password123!"
        });

        var ex2 = (await act2.Should().ThrowAsync<IdentityProviderException>()).Which;
        ex2.IsTransient.Should().BeTrue();
        ex2.UserMessage.Should().NotContainEquivalentOf("clerk");
        ex2.UserMessage.Should().Be("Unable to create the user account right now. Please try again later.");
    }
}
